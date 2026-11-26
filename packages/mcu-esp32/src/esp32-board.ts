import { ClockedDevice, Part, PartInputAction, PartState, Pin, RAIL_RESISTANCE, RunLimit, ScheduledEvent, ms, t, us } from '@sim/core';
import { ESP32_VCC, type Esp32Spec } from './boards';
import {
  BRIDGE_VERSION,
  BridgeFrame,
  FrameDecoder,
  I2C_NACK,
  I2C_OP_EXEC,
  I2C_OP_MASK,
  IN_LEVEL,
  IN_REPLY,
  IN_ROUTE_NONE,
  MSG_ADC,
  MSG_ADC_DATA,
  MSG_GRANT,
  MSG_HOLD,
  MSG_HELLO,
  MSG_I2C,
  MSG_I2C_DATA,
  MSG_I2C_DONE,
  MSG_INPUT,
  MSG_IN_ROUTE,
  MSG_LEDC,
  MSG_MBOX,
  MSG_MBOX_DATA,
  MSG_MBOX_DONE,
  MSG_MBOX_NOTIFY,
  MBOX_OP_CALL,
  MBOX_OP_DATA,
  MSG_PIN,
  MSG_RMT,
  MSG_SPI,
  MSG_SPI_DATA,
  MSG_SPI_DONE,
  MSG_SYNC,
  MSG_UART,
  MSG_UART_RX,
  PIN_INVERT,
  PIN_LEVEL,
  PIN_OPEN_DRAIN,
  PIN_OUTPUT,
  PIN_PERIPH,
  PIN_PULLDOWN,
  PIN_PULLUP,
  RMT_CHANNELS,
  SIG_I2C,
  SIG_LEDC_HS0,
  SIG_LEDC_LS7,
  SIG_RMT_OUT0,
  SIG_SPI,
  SIG_UART,
  SPI_OP_DATA,
  SPI_OP_EXEC,
  SPI_OP_MASK,
  SPI_REPLY,
  UART_TX,
  encodeFrame,
} from './bridge-protocol';
import { ADC_MAX_RAW, adcFullScaleMv, adcRawFromVoltage } from './adc';
import { Esp32Ble } from './ble';
import { Esp32BtSerial } from './bt-serial';
import { Esp32EspNow } from './espnow';
import { Esp32Host, createEsp32Host } from './host';
import { Esp32I2cBus } from './i2c-bus';
import { Esp32Wifi, MBOX_OP_BLE_FIRST, MBOX_OP_BLE_LAST, MBOX_OP_BT_FIRST, MBOX_OP_BT_LAST, MBOX_OP_ESPNOW_INIT, MBOX_OP_ESPNOW_LAST, MBOX_OP_WIFI_IP, RSSI_OUT_OF_RANGE, boardMac, parseAccessPoints } from './mailbox';
import { Esp32Rmt } from './rmt';
import { Esp32SpiBus } from './spi-bus';
import { Esp32Uarts } from './uart';

export type SerialListener = (byte: number) => void;

/** GPIO driver at the default drive strength (~40 ohm); internal pulls are ~45 kohm. */
const OUTPUT_RESISTANCE = 40;
const PULL_RESISTANCE = 45_000;
/** 3.3 V logic: anything above VDD + 0.3 V is outside the absolute maximum rating. */
const MAX_PIN_VOLTAGE = 3.6;
/** LEDC high fraction of a constantly high output. */
const DUTY_FULL = 0xffff;
/** Faster PWM is slowed down to this period (same duty): every edge is a simulation event. */
const MIN_PWM_PERIOD_NS = us(50);

export interface Esp32SyncOptions {
  /** SYNC heartbeat of QEMU in virtual time: the simulation trails QEMU by about one quantum. */
  quantumNs?: number;
  /** How far QEMU may run ahead of the simulation before it pauses itself; upper bound of input latency. */
  windowNs?: number;
}

/** Virtual WiFi of the board (used by the simulator's WiFi library, see `firmware/libraries`). */
export interface Esp32NetworkOptions {
  /** Access points as "ssid:password;ssid2:password2" (empty password = open network). */
  networks?: string;
  /** Signal of the first access point in dBm; RSSI_OUT_OF_RANGE (-100) = out of reach. */
  rssi?: number;
  /** The virtual network reaches the host's internet; otherwise only the board's own web server is reachable. */
  internet?: boolean;
  /** Extra virtual distance of the ESP-NOW radio in metres (long-range experiments). */
  extraDistance?: number;
}

export const DEFAULT_ESP32_NETWORK: Required<Esp32NetworkOptions> = { networks: 'HomeWiFi:12345678;GuestNet:', rssi: -55, internet: true, extraDistance: 0 };

export const DEFAULT_ESP32_SYNC: Required<Esp32SyncOptions> = { quantumNs: ms(1), windowNs: ms(40) };

type BridgeState = 'off' | 'waiting' | 'connected';

/** Peripheral output signal the GPIO matrix routes to a pad. */
interface SignalRoute {
  signal: number;
  invert: boolean;
}

interface LedcOutput {
  periodNs: number;
  /** High fraction, 0..DUTY_FULL. */
  duty: number;
}

/**
 * ESP32 / ESP32-C3 running the real firmware inside QEMU (Espressif fork) behind an `Esp32Host`.
 *
 * With the patched QEMU (GPIO bridge) the simulation follows QEMU's deterministic virtual clock (`-icount`):
 * pad changes arrive stamped with QEMU time and are replayed at exactly that time (`qemuBase + t`), and the
 * board's `horizonNs` keeps the whole simulation from running past the last time QEMU reported. QEMU in turn
 * pauses itself when it gets more than `windowNs` ahead (GRANT frames), so a slow simulation slows QEMU down.
 * Inputs (net levels) are applied in QEMU on receipt, i.e. up to one quantum + transport late.
 * LEDC (analogWrite/ledcWrite) outputs are replayed as real HIGH/LOW edges on the pads the GPIO matrix routes them to.
 * I2C (Wire) transactions, ADC conversions (analogRead) and SPI transfers that read MISO block QEMU until the
 * simulation has caught up with them and answered (see `answerAt`); write-only SPI transfers are replayed in time.
 * UART1/UART2 (Serial1/Serial2) bytes and RMT symbols (NeoPixel, rmtWrite) are replayed as waveforms on their pads;
 * bytes decoded on a UART RX pad go back to QEMU.
 * Without the bridge (stock QEMU) only Serial works and the clocks are loosely coupled.
 */
export class Esp32Board extends Part implements ClockedDevice {
  private readonly gpioPins = new Map<number, Pin>();
  private readonly serialListeners = new Set<SerialListener>();
  private readonly sync: Required<Esp32SyncOptions>;
  private host: Esp32Host | null = null;
  private image: Uint8Array | null = null;
  private timeBase = 0;
  private paused = false;
  private bridge: BridgeState = 'off';
  private session = 0;
  /** Simulation time of QEMU's virtual time 0. */
  private qemuBase = 0;
  /** Latest QEMU time known to be fully reported. */
  private qemuTime = 0;
  private granted = 0;
  private decoder = new FrameDecoder();
  private outbox: Uint8Array[] = [];
  private flushQueued = false;
  /** Last level sent per GPIO. */
  private readonly sentLevels = new Map<number, boolean>();
  /** GPIOs currently driven by the firmware (their net level is not reported back). */
  private readonly driving = new Set<number>();
  private readonly warned = new Set<string>();
  /** Pads routed to a peripheral output signal (classic ESP32 only). */
  private readonly routes = new Map<number, SignalRoute>();
  private readonly ledc = new Map<number, LedcOutput>();
  private readonly pwmEvents = new Map<number, ScheduledEvent>();
  private readonly i2cBuses: Esp32I2cBus[] = [];
  private i2cSteps: BridgeFrame[] = [];
  /** GPIO feeding each peripheral input signal (GPIO matrix). */
  private readonly inputRoutes = new Map<number, number>();
  private readonly spiBuses = new Map<number, Esp32SpiBus>();
  /** MOSI bytes of the SPI transaction being received, per host. */
  private readonly spiBytes = new Map<number, number[]>();
  private uarts!: Esp32Uarts;
  private rmt!: Esp32Rmt;
  private catchUpQueued = false;
  private readonly network: Required<Esp32NetworkOptions>;
  private wifi!: Esp32Wifi;
  private espnow!: Esp32EspNow;
  private bt!: Esp32BtSerial;
  private ble!: Esp32Ble;
  /** Request bytes of the mailbox call being received. */
  private mboxBytes: number[] = [];
  /** Host port forwarded to the board's TCP port 80 (web server), once QEMU runs. */
  private webPort = 0;

  constructor(
    id: string,
    readonly spec: Esp32Spec,
    sync: Esp32SyncOptions = {},
    network: Esp32NetworkOptions = {},
  ) {
    super(id, spec.type);
    this.network = {
      networks: network.networks ?? DEFAULT_ESP32_NETWORK.networks,
      rssi: network.rssi ?? DEFAULT_ESP32_NETWORK.rssi,
      internet: network.internet ?? DEFAULT_ESP32_NETWORK.internet,
      extraDistance: network.extraDistance ?? DEFAULT_ESP32_NETWORK.extraDistance,
    };
    this.sync = {
      quantumNs: sync.quantumNs ?? DEFAULT_ESP32_SYNC.quantumNs,
      windowNs: sync.windowNs ?? DEFAULT_ESP32_SYNC.windowNs,
    };
    for (const def of spec.pins) {
      const pin = this.addPin(def.name);
      if (def.voltage !== undefined) pin.drive(def.voltage, RAIL_RESISTANCE);
      if (def.gpio !== undefined) this.gpioPins.set(def.gpio, pin);
    }
  }

  get timeNs(): number {
    return this.timeBase;
  }

  /** While the bridge is up, the simulation may not pass the last QEMU time it has heard of. */
  get horizonNs(): number {
    return this.host && this.bridge !== 'off' ? Math.min(this.qemuBase + this.qemuTime, this.rmt.holdUntil) : Number.POSITIVE_INFINITY;
  }

  get running(): boolean {
    return this.host !== null && !this.paused;
  }

  /** True once the patched QEMU has connected its GPIO bridge. */
  get gpioBridged(): boolean {
    return this.bridge === 'connected';
  }

  /** Stores the merged flash image (as produced by arduino-cli for esp32:esp32); QEMU boots it on the next run. */
  loadProgram(image: Uint8Array): void {
    this.image = image;
    this.reset();
  }

  /** Power-cycles the emulated chip: the QEMU process is restarted from the flashed image. */
  reset(): void {
    this.shutdown();
    for (const pin of this.gpioPins.values()) pin.release();
  }

  /** Kills the QEMU process; must be called when the simulation is discarded. */
  shutdown(): void {
    this.session++;
    this.host?.stop();
    this.host = null;
    this.bridge = 'off';
    this.outbox = [];
    this.sentLevels.clear();
    this.driving.clear();
    this.routes.clear();
    this.ledc.clear();
    for (const gpio of [...this.pwmEvents.keys()]) this.stopPwm(gpio);
    for (const bus of this.i2cBuses) bus.reset();
    this.i2cSteps = [];
    this.inputRoutes.clear();
    this.spiBytes.clear();
    this.uarts?.reset();
    this.rmt?.reset();
    this.mboxBytes = [];
    this.webPort = 0;
    if (this.wifi) this.wifi = this.createWifi();
    this.espnow?.reset();
    this.bt?.reset();
    this.ble?.reset();
  }

  /** Live settings: `wifiRssi` (signal of the first access point, dBm) and `extraDistance` (ESP-NOW, Bluetooth and BLE range, m). */
  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'wifiRssi') {
      this.network.rssi = Math.max(RSSI_OUT_OF_RANGE, Math.min(-20, value));
      this.wifi.setSignal(this.network.rssi);
    } else if (key === 'extraDistance') {
      this.network.extraDistance = Math.min(2000, Math.max(0, value));
      this.espnow.extraDistanceM = this.network.extraDistance;
      this.bt.extraDistanceM = this.network.extraDistance;
      this.ble.extraDistanceM = this.network.extraDistance;
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    // Same socket as the grants: a grant already on its way can no longer restart a paused QEMU.
    if (this.bridge === 'connected') this.send(encodeFrame(MSG_HOLD, 0, paused ? 1 : 0, 0));
    if (paused) this.host?.pause();
    else this.host?.resume();
  }

  onSerial(listener: SerialListener): () => void {
    this.serialListeners.add(listener);
    return () => this.serialListeners.delete(listener);
  }

  /** Bytes typed into the serial monitor: delivered to UART0. */
  serialWrite(data: string | Uint8Array): void {
    this.host?.write(typeof data === 'string' ? new TextEncoder().encode(data) : data);
  }

  runUntil(targetNs: number, limit: RunLimit): void {
    const stop = Math.min(targetNs, limit.nextTime());
    if (this.image && !this.host) this.boot(Math.max(this.timeBase, stop));
    this.timeBase = Math.max(this.timeBase, Math.min(stop, this.horizonNs));
    this.grant();
  }

  getState(): PartState {
    return {
      running: this.running,
      wifiSsid: this.wifi.connectedSsid,
      wifiIp: this.wifi.ip,
      webPort: this.webPort,
      espnow: { ...this.espnow.stats },
      extraDistance: this.espnow.extraDistanceM,
      bt: this.bt.getState(),
      ble: this.ble.getState(),
    };
  }

  protected onAttach(): void {
    for (const [gpio, pin] of this.gpioPins) pin.onChange(() => this.onPinNetChange(gpio, pin));
    const drive = (signal: number, high: boolean) => this.driveSignal(signal, high);
    this.uarts = new Esp32Uarts(this.sim, {
      drive,
      receive: (uart, byte) => {
        if (this.bridge === 'connected') this.send(encodeFrame(MSG_UART_RX, uart, 0, Math.max(0, this.sim.now - this.qemuBase), byte));
      },
    });
    this.rmt = new Esp32Rmt(this.sim, drive);
    this.wifi = this.createWifi();
    this.espnow = new Esp32EspNow(
      this.sim,
      this,
      boardMac(this.id),
      (bits) => this.notifyFirmware(bits),
      (w) => this.sim.circuit.warn(`${this.id}:${w.key}`, w.message, w.level, { partId: this.id, hint: w.hint }),
      () => this.espnowRadios(),
      this.network.extraDistance,
    );
    this.bt = new Esp32BtSerial(
      this,
      boardMac(this.id),
      this.spec.machine === 'esp32',
      (bits) => this.notifyFirmware(bits),
      (w) => this.sim.circuit.warn(`${this.id}:${w.key}`, w.message, w.level, { partId: this.id, hint: w.hint }),
      this.network.extraDistance,
    );
    this.bt.attach(this.sim);
    this.ble = new Esp32Ble(
      this,
      boardMac(this.id),
      (bits) => this.notifyFirmware(bits),
      (w) => this.sim.circuit.warn(`${this.id}:${w.key}`, w.message, w.level, { partId: this.id, hint: w.hint }),
      this.network.extraDistance,
    );
    this.ble.attach(this.sim);
  }

  /** Lets phones and Bluetooth modules find the board's SerialBT endpoint (`listBtEndpoints`). */
  get btEndpoint(): Esp32BtSerial {
    return this.bt;
  }

  /** Lets BLE phones find the board's GATT server (`listBleDevices`). */
  get bleDevice(): Esp32Ble {
    return this.ble;
  }

  private *espnowRadios(): Iterable<Esp32EspNow> {
    for (const part of this.sim.parts.values()) if (part instanceof Esp32Board) yield part.espnow;
  }

  private notifyFirmware(bits: number): void {
    if (this.bridge === 'connected') this.send(encodeFrame(MSG_MBOX_NOTIFY, 0, 0, 0, bits));
  }

  private createWifi(): Esp32Wifi {
    return new Esp32Wifi(
      boardMac(this.id),
      parseAccessPoints(this.network.networks, this.network.rssi),
      (bits) => this.notifyFirmware(bits),
      (w) => this.sim.circuit.warn(`${this.id}:${w.key}`, w.message, w.level, { partId: this.id, hint: w.hint }),
    );
  }

  /** The board's web server (port 80) is reachable from the host through QEMU's port forward. */
  private reportAddress(): void {
    if (!this.wifi.ip) return;
    const web = this.webPort
      ? t(
          ` Kartın 80 numaralı portu bu bilgisayarda http://127.0.0.1:${this.webPort}/ adresinden açılır.`,
          ` The board's port 80 is reachable on this computer at http://127.0.0.1:${this.webPort}/.`,
        )
      : '';
    this.sim.circuit.warn(
      `${this.id}:wifi-ip`,
      t(
        `${this.spec.type} WiFi'ye bağlandı: IP ${this.wifi.ip} ("${this.wifi.connectedSsid}").${web}`,
        `${this.spec.type} connected to WiFi: IP ${this.wifi.ip} ("${this.wifi.connectedSsid}").${web}`,
      ),
      'info',
      {
        partId: this.id,
        hint: web
          ? t('WebServer kullanıyorsan bu adresi tarayıcıda aç.', 'If you use WebServer, open this address in your browser.')
          : t('Sanal ağ 192.168.1.0/24; ağ geçidi 192.168.1.1.', 'Virtual network 192.168.1.0/24; gateway 192.168.1.1.'),
      },
    );
  }

  /** Firmware mailbox request (WiFi library): answered at the request's simulation time. */
  private onMbox(frame: BridgeFrame, session: number): void {
    if (frame.flags === MBOX_OP_DATA) {
      for (let i = 0; i < Math.min(frame.extra, 4); i++) this.mboxBytes.push((frame.arg >>> (8 * i)) & 0xff);
      return;
    }
    if (frame.flags !== MBOX_OP_CALL) return;
    const tx = new Uint8Array(this.mboxBytes);
    this.mboxBytes = [];
    this.answerAt(frame, session, 'WiFi', () => {
      let reply: { status: number; rx?: Uint8Array } = { status: -1 };
      try {
        const espnowOp = frame.pin >= MBOX_OP_ESPNOW_INIT && frame.pin <= MBOX_OP_ESPNOW_LAST;
        const btOp = frame.pin >= MBOX_OP_BT_FIRST && frame.pin <= MBOX_OP_BT_LAST;
        const bleOp = frame.pin >= MBOX_OP_BLE_FIRST && frame.pin <= MBOX_OP_BLE_LAST;
        if (bleOp) reply = this.ble.handle(frame.pin, tx);
        else if (btOp) reply = this.bt.handle(frame.pin, tx);
        else reply = espnowOp ? this.espnow.handle(frame.pin, tx) : this.wifi.handle(frame.pin, tx);
        if (frame.pin === MBOX_OP_WIFI_IP) this.reportAddress();
      } finally {
        const time = Math.max(0, this.sim.now - this.qemuBase);
        const rx = reply.rx ?? new Uint8Array(0);
        for (let i = 0; i < rx.length; i += 4) {
          const n = Math.min(4, rx.length - i);
          let arg = 0;
          for (let j = 0; j < n; j++) arg |= rx[i + j] << (8 * j);
          this.send(encodeFrame(MSG_MBOX_DATA, frame.pin, 0, time, arg >>> 0, n));
        }
        this.send(encodeFrame(MSG_MBOX_DONE, frame.pin, 0, time, reply.status >>> 0));
      }
    });
  }

  private boot(at: number): void {
    const host = createEsp32Host(this.id);
    const session = ++this.session;
    const live = () => this.session === session;
    this.timeBase = this.qemuBase = at;
    this.qemuTime = this.granted = 0;
    this.decoder = new FrameDecoder();
    this.bridge = 'waiting';
    host.onSerial((bytes) => {
      if (live()) for (const byte of bytes) for (const listener of this.serialListeners) listener(byte);
    });
    host.onBridge((bytes) => {
      if (live()) this.decoder.push(bytes, (frame) => this.onFrame(frame, session));
    });
    host.onBridgeStatus((available) => {
      if (!live() || available) return;
      this.bridge = 'off';
      this.warnNoBridge();
    });
    host.onError((message) => {
      if (!live()) return;
      this.bridge = 'off';
      this.sim.circuit.warn(
        `${this.id}:qemu`,
        t(`ESP32 emülatörü (QEMU) hata verdi: ${message}`, `ESP32 emulator (QEMU) error: ${message}`),
        'error',
        {
          partId: this.id,
          hint: t(
            'Derleme çıktısı geçerli bir 4 MB birleşik imaj olmalı; sorun sürerse Durdur ve yeniden Çalıştır.',
            'Build output must be a valid 4 MB merged flash image; if the issue persists, Stop and Run again.',
          ),
        },
      );
    });
    this.host = host;
    this.checkStraps();
    host.onNetwork?.((info) => {
      if (live()) this.webPort = info.webPort;
    });
    host.start(this.image!, this.spec.machine, { quantumNs: this.sync.quantumNs, network: { internet: this.network.internet } });
    if (this.paused) host.pause();
  }

  private onFrame(frame: BridgeFrame, session: number): void {
    switch (frame.type) {
      case MSG_HELLO:
        if (frame.arg !== BRIDGE_VERSION) {
          this.bridge = 'off';
          this.warnOnce(
            'bridge-version',
            t(
              `ESP32 GPIO köprüsü sürümü uyuşmuyor (QEMU ${frame.arg}, simülatör ${BRIDGE_VERSION}); GPIO kapalı.`,
              `ESP32 GPIO bridge version mismatch (QEMU ${frame.arg}, simulator ${BRIDGE_VERSION}); GPIO disabled.`,
            ),
            'warning',
            t("tools/build-qemu.ps1 ile QEMU'yu yeniden derle.", 'Rebuild QEMU with tools/build-qemu.ps1.'),
          );
          return;
        }
        this.bridge = 'connected';
        if (this.paused) this.send(encodeFrame(MSG_HOLD, 0, 1, 0));
        for (const gpio of this.gpioPins.keys()) this.sendInput(gpio, true);
        this.grant();
        break;
      case MSG_SYNC:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        break;
      case MSG_PIN:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.sim.scheduleAt(this.qemuBase + frame.time, () => {
          if (this.session === session) this.applyPin(frame.pin, frame.flags, frame.arg);
        });
        break;
      case MSG_LEDC:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.sim.scheduleAt(this.qemuBase + frame.time, () => {
          if (this.session === session) this.applyLedc(frame.pin, { periodNs: frame.arg, duty: frame.flags | (frame.extra << 8) });
        });
        break;
      case MSG_I2C:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        if ((frame.flags & I2C_OP_MASK) === I2C_OP_EXEC) this.onI2cExec(frame, session);
        else this.i2cSteps.push(frame);
        break;
      case MSG_ADC:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.answerAt(frame, session, 'ADC', () => this.runAdc(frame));
        break;
      case MSG_SPI:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.onSpiFrame(frame, session);
        break;
      case MSG_MBOX:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.onMbox(frame, session);
        break;
      case MSG_IN_ROUTE:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.sim.scheduleAt(this.qemuBase + frame.time, () => {
          if (this.session !== session) return;
          if (frame.pin === IN_ROUTE_NONE) this.inputRoutes.delete(frame.arg);
          else this.inputRoutes.set(frame.arg, frame.pin);
          this.routeUartRx(frame.arg);
        });
        break;
      case MSG_UART:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.sim.scheduleAt(this.qemuBase + frame.time, () => {
          if (this.session !== session) return;
          this.uarts.setFormat(frame.pin, frame.flags);
          if (frame.flags & UART_TX) this.uarts.transmit(frame.pin, frame.extra, frame.arg);
          else this.uarts.setBaud(frame.pin, frame.arg);
        });
        break;
      case MSG_RMT:
        this.qemuTime = Math.max(this.qemuTime, frame.time);
        this.rmt.onFrame(frame, this.qemuBase + frame.time);
        break;
    }
  }

  /** Points the UART receiver at the pad now feeding a UART RX signal (classic ESP32 signal numbers). */
  private routeUartRx(signal: number): void {
    if (this.spec.machine !== 'esp32') return;
    for (const [uart, rxSignal] of Object.entries(SIG_UART)) {
      if (rxSignal !== signal) continue;
      const gpio = this.inputRoutes.get(signal);
      this.uarts.route(Number(uart), gpio, gpio === undefined ? undefined : this.gpioPins.get(gpio));
    }
  }

  private driveSignal(signal: number, high: boolean): void {
    for (const [gpio, route] of this.routes) {
      const pin = this.gpioPins.get(gpio);
      if (route.signal === signal && pin) this.driveRoutedPad(gpio, pin, high);
    }
  }

  /** Idle level of a pad routed to a UART TX or RMT output signal; null for other pads. */
  private signalIdle(gpio: number): boolean | null {
    const signal = this.routes.get(gpio)?.signal;
    if (signal === undefined) return null;
    const uart = Object.entries(SIG_UART).find(([, s]) => s === signal)?.[0];
    if (uart !== undefined) return !this.uarts.txInverted(Number(uart));
    if (signal >= SIG_RMT_OUT0 && signal < SIG_RMT_OUT0 + RMT_CHANNELS) return this.rmt.idleLevel(signal - SIG_RMT_OUT0);
    return null;
  }

  private onI2cExec(frame: BridgeFrame, session: number): void {
    const steps = this.i2cSteps;
    this.i2cSteps = [];
    this.answerAt(frame, session, 'I2C', () => this.runI2c(frame.pin, steps));
  }

  /** Collects the MOSI bytes of a transaction; EXEC runs it (answered right away when QEMU waits for MISO). */
  private onSpiFrame(frame: BridgeFrame, session: number): void {
    const host = frame.pin;
    const op = frame.flags & SPI_OP_MASK;
    const bytes = this.spiBytes.get(host) ?? [];
    if (op === SPI_OP_DATA) {
      for (let i = 0; i < Math.min(frame.extra, 4); i++) bytes.push((frame.arg >>> (8 * i)) & 0xff);
      this.spiBytes.set(host, bytes);
      return;
    }
    if (op !== SPI_OP_EXEC) return;
    this.spiBytes.delete(host);
    if (frame.flags & SPI_REPLY) {
      this.answerAt(frame, session, 'SPI', () => this.runSpi(host, bytes, true));
      return;
    }
    this.sim.scheduleAt(this.qemuBase + frame.time, () => {
      if (this.session === session) this.runSpi(host, bytes, false);
    });
  }

  /**
   * QEMU sent a request (I2C command list, ADC conversion, SPI transfer) and blocks (its virtual time stands still)
   * until the answer. Every frame up to the request has arrived, so the horizon reaches the request time: the
   * simulation is pushed there right away (unless paused) and `answer` runs at exactly that time. Without the push
   * the answer would wait for the next step of the caller's run loop, i.e. one loop tick per request.
   * Paused too: QEMU runs to the end of its grant window before it stops, and the answer (an SPI read depends on
   * the CS level) must see the pin frames before it, so the simulation still catches up to the request time.
   */
  private answerAt(frame: BridgeFrame, session: number, label: string, answer: () => void): void {
    const at = this.qemuBase + frame.time;
    // An event clamped to `now` would not fire until time moves, and time cannot move while QEMU waits.
    if (at <= this.sim.now) {
      answer();
      return;
    }
    this.sim.scheduleAt(at, () => {
      if (this.session === session) answer();
    });
    if (this.catchUpQueued) return;
    this.catchUpQueued = true;
    queueMicrotask(() => {
      this.catchUpQueued = false;
      if (this.session !== session || !Number.isFinite(this.horizonNs)) return;
      try {
        this.sim.runUntil(this.horizonNs);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.sim.circuit.warn(
          `${this.id}:${label.toLowerCase()}-run`,
          t(
            `ESP32 ${label} işlemi sırasında simülasyon hata verdi: ${message}`,
            `Simulation error during ESP32 ${label} operation: ${message}`,
          ),
          'error',
          {
            partId: this.id,
            hint: t(
              `Simülasyonu durdurup yeniden başlat; sorun sürerse ${label} modülünün bağlantılarını kontrol et.`,
              `Stop and restart the simulation; if the issue persists, check the ${label} module wiring.`,
            ),
          },
        );
      }
    });
  }

  private runI2c(controller: number, steps: BridgeFrame[]): void {
    const signals = SIG_I2C[controller];
    let result = { data: [] as number[], nackCommand: 0 as number | null };
    try {
      if (signals) {
        this.i2cBuses[controller] ??= new Esp32I2cBus(
          this.sim,
          () => ({ sda: this.signalPin(signals.sda), scl: this.signalPin(signals.scl) }),
          this.id,
        );
        result = this.i2cBuses[controller].execute(steps);
      }
    } catch (err) {
      // QEMU blocks until DONE arrives, so a throwing target must still be answered (as a NACK).
      result = { data: [], nackCommand: 0 };
      const message = err instanceof Error ? err.message : String(err);
      this.sim.circuit.warn(
        `${this.id}:i2c-error`,
        t(`ESP32 I2C işleminde bir modül hata verdi: ${message}`, `A module failed during ESP32 I2C operation: ${message}`),
        'error',
        {
          partId: this.id,
          hint: t(
            'İşlem NACK olarak döndü; I2C modülünün adresini ve bağlantılarını kontrol et.',
            'Transaction returned NACK; check the I2C module address and wiring.',
          ),
        },
      );
    }
    const time = Math.max(0, this.sim.now - this.qemuBase);
    for (const byte of result.data) this.send(encodeFrame(MSG_I2C_DATA, controller, 0, time, byte));
    const nack = result.nackCommand !== null;
    this.send(encodeFrame(MSG_I2C_DONE, controller, nack ? I2C_NACK : 0, time, 0, result.nackCommand ?? 0));
  }

  /** ADC conversion of the pad's net voltage; QEMU scales the 12-bit reading to the configured width. */
  private runAdc(frame: BridgeFrame): void {
    const atten = frame.flags & 3;
    const pin = this.gpioPins.get(frame.pin);
    const voltage = pin?.voltage ?? Number.NaN;
    // Floating input: readings wander around mid-scale like a real unconnected ADC pin.
    const raw = Number.isNaN(voltage) ? 1500 + Math.floor(Math.random() * 1000) : adcRawFromVoltage(voltage, atten, frame.extra);
    if (raw >= ADC_MAX_RAW && pin) this.warnAdcSaturated(frame.pin, pin, voltage, atten);
    this.send(encodeFrame(MSG_ADC_DATA, frame.pin, 0, Math.max(0, this.sim.now - this.qemuBase), raw));
  }

  private warnAdcSaturated(gpio: number, pin: Pin, voltage: number, atten: number): void {
    const range = (adcFullScaleMv(atten) / 1000).toFixed(2);
    this.warnOnce(
      `adc-full-${gpio}`,
      t(
        `ESP32 ${pin.name} (GPIO${gpio}) ADC girişinde ${voltage.toFixed(2)} V var: seçili zayıflatmanın ölçüm aralığı ~${range} V, analogRead 4095'te kalıyor.`,
        `ESP32 ${pin.name} (GPIO${gpio}) ADC input is at ${voltage.toFixed(2)} V: the selected attenuation range is ~${range} V, so analogRead saturates at 4095.`,
      ),
      'info',
      t(
        'Gerilimi bir bölücüyle düşür (ör. 10 kΩ + 10 kΩ ile yarıya) ya da analogSetAttenuation(ADC_11db) ile en geniş aralığı seç; ' +
          "ADC pinine 3.3 V'tan yüksek gerilim verme.",
        'Step down the voltage with a divider (e.g. 10 kΩ + 10 kΩ to halve it) or select the widest range with analogSetAttenuation(ADC_11db); ' +
          'do not apply more than 3.3 V to an ADC pin.',
      ),
    );
  }

  /** Runs one SPI transaction on the targets of `host`; answers QEMU with the MISO bytes when it waits for them. */
  private runSpi(host: number, bytes: number[], reply: boolean): void {
    let miso: number[] = [];
    try {
      miso = this.spiBus(host)?.transfer(bytes) ?? [];
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.sim.circuit.warn(
        `${this.id}:spi-error`,
        t(`ESP32 SPI işleminde bir modül hata verdi: ${message}`, `A module failed during ESP32 SPI operation: ${message}`),
        'error',
        {
          partId: this.id,
          hint: t(
            'SPI modülünün bağlantılarını (SCK, MOSI, MISO, CS) ve beslemesini kontrol et.',
            'Check the SPI module wiring (SCK, MOSI, MISO, CS) and power supply.',
          ),
        },
      );
    }
    if (!reply) return;
    const time = Math.max(0, this.sim.now - this.qemuBase);
    for (let i = 0; i < bytes.length; i += 4) {
      const count = Math.min(4, bytes.length - i);
      let word = 0;
      for (let n = 0; n < count; n++) word |= (miso[i + n] ?? 0xff) << (8 * n);
      this.send(encodeFrame(MSG_SPI_DATA, host, 0, time, word >>> 0, count));
    }
    this.send(encodeFrame(MSG_SPI_DONE, host, 0, time));
  }

  private spiBus(host: number): Esp32SpiBus | undefined {
    const signals = SIG_SPI[host];
    if (!signals) return undefined;
    let bus = this.spiBuses.get(host);
    if (!bus) {
      bus = new Esp32SpiBus(
        this.sim,
        () => ({
          sck: this.signalPin(signals.sck),
          mosi: this.signalPin(signals.mosi),
          miso: this.gpioPins.get(this.inputRoutes.get(signals.miso) ?? -1),
        }),
        this.id,
      );
      this.spiBuses.set(host, bus);
    }
    return bus;
  }

  private signalPin(signal: number): Pin | undefined {
    for (const [gpio, route] of this.routes) if (route.signal === signal) return this.gpioPins.get(gpio);
    return undefined;
  }

  private ledcChannel(gpio: number): number | null {
    const signal = this.routes.get(gpio)?.signal;
    return signal !== undefined && signal >= SIG_LEDC_HS0 && signal <= SIG_LEDC_LS7 ? signal - SIG_LEDC_HS0 : null;
  }

  private applyLedc(channel: number, output: LedcOutput): void {
    this.ledc.set(channel, output);
    for (const gpio of this.routes.keys()) if (this.ledcChannel(gpio) === channel) this.updatePwm(gpio);
  }

  /**
   * Drives a LEDC pad with real edges; 0 % and 100 % are constant levels. Like the hardware, a new duty or period
   * takes effect at the next period start: restarting the running period would turn a servo updated every 15 ms
   * into a 15 ms period, or keep the pin HIGH when updates come faster than the HIGH time.
   */
  private updatePwm(gpio: number): void {
    const pin = this.gpioPins.get(gpio);
    const shape = pin ? this.pwmShape(gpio, true) : null;
    if (!pin || !shape) return this.stopPwm(gpio);
    if ('level' in shape) {
      this.stopPwm(gpio);
      this.driveRoutedPad(gpio, pin, shape.level);
      return;
    }
    if (this.pwmEvents.has(gpio)) return;
    const rise = () => {
      const current = this.pwmShape(gpio, false);
      if (!current || 'level' in current) {
        this.pwmEvents.delete(gpio);
        this.updatePwm(gpio);
        return;
      }
      this.driveRoutedPad(gpio, pin, true);
      this.pwmEvents.set(gpio, this.sim.schedule(current.highNs, () => {
        this.driveRoutedPad(gpio, pin, false);
        this.pwmEvents.set(gpio, this.sim.schedule(current.periodNs - current.highNs, rise));
      }));
    };
    rise();
  }

  /** Drives a pad from its routed peripheral signal (LEDC, UART TX, RMT), honouring the matrix inversion. */
  private driveRoutedPad(gpio: number, pin: Pin, high: boolean): void {
    const invert = this.routes.get(gpio)?.invert ?? false;
    pin.drive(high !== invert ? ESP32_VCC : 0, OUTPUT_RESISTANCE);
  }

  /** The LEDC waveform currently routed to `gpio`: a constant level or one period's timing. */
  private pwmShape(gpio: number, warn: boolean): { level: boolean } | { periodNs: number; highNs: number } | null {
    const channel = this.ledcChannel(gpio);
    if (channel === null) return null;
    const { periodNs, duty } = this.ledc.get(channel) ?? { periodNs: 0, duty: 0 };
    if (!periodNs || duty === 0 || duty >= DUTY_FULL) return { level: duty >= DUTY_FULL };
    let period = periodNs;
    if (period < MIN_PWM_PERIOD_NS) {
      const kHz = (ns: number) => (1e6 / ns).toFixed(0);
      if (warn) this.warnOnce(
        `pwm-fast-${gpio}`,
        t(
          `ESP32 GPIO${gpio} PWM frekansı ${kHz(period)} kHz; simülasyonda ${kHz(MIN_PWM_PERIOD_NS)} kHz'e düşürüldü (doluluk oranı aynı).`,
          `ESP32 GPIO${gpio} PWM frequency is ${kHz(period)} kHz; clamped to ${kHz(MIN_PWM_PERIOD_NS)} kHz in simulation (same duty cycle).`,
        ),
        'info',
        t(
          `LED parlaklığı, motor hızı gibi ortalamaya bağlı sonuçlar doğru çıkar; frekansın kendisi önemliyse (ör. buzzer tonu) ${kHz(MIN_PWM_PERIOD_NS)} kHz altında bir frekans seç.`,
          `Average-based effects like LED brightness and motor speed remain accurate; if the frequency itself matters (e.g. buzzer tone), pick a frequency below ${kHz(MIN_PWM_PERIOD_NS)} kHz.`,
        ),
      );
      period = MIN_PWM_PERIOD_NS;
    }
    return { periodNs: period, highNs: Math.min(period - 1, Math.max(1, Math.round((period * duty) / DUTY_FULL))) };
  }

  private stopPwm(gpio: number): void {
    const event = this.pwmEvents.get(gpio);
    if (!event) return;
    this.sim.cancel(event);
    this.pwmEvents.delete(gpio);
  }

  /** Lets QEMU run up to `windowNs` ahead of the simulation; sent in steps to keep the traffic low. */
  private grant(): void {
    if (this.bridge !== 'connected') return;
    const target = this.timeBase - this.qemuBase + this.sync.windowNs;
    if (target - this.granted < Math.max(us(100), this.sync.windowNs / 8)) return;
    this.granted = target;
    this.send(encodeFrame(MSG_GRANT, 0, 0, target));
  }

  private applyPin(gpio: number, flags: number, signal: number): void {
    const pin = this.gpioPins.get(gpio);
    if (this.spec.flashPins.includes(gpio) && flags & PIN_OUTPUT) {
      this.warnOnce(
        `flash-${gpio}`,
        t(
          `ESP32 GPIO${gpio} SPI flash'a bağlıdır; çıkış yapmak gerçek kartta çökmeye yol açar.`,
          `ESP32 GPIO${gpio} is connected to SPI flash; driving it as an output crashes a real board.`,
        ),
        'warning',
        t(
          "GPIO6–11 (ESP32-C3'te 12–17) pinlerini kullanma; başka bir GPIO seç.",
          'Do not use GPIO6–11 (12–17 on ESP32-C3); choose another GPIO.',
        ),
      );
    }
    // Signal numbers of the classic ESP32 matrix (the C3 model has no LEDC/I2C to route).
    if (flags & PIN_PERIPH && this.spec.machine === 'esp32') this.routes.set(gpio, { signal, invert: (flags & PIN_INVERT) !== 0 });
    else this.routes.delete(gpio);
    if (!pin) return;
    const inputOnly = this.spec.inputOnly.includes(gpio);
    let output = (flags & PIN_OUTPUT) !== 0 || this.ledcChannel(gpio) !== null || this.signalIdle(gpio) !== null;
    if (output && inputOnly) {
      this.warnOnce(
        `input-only-${gpio}`,
        t(
          `ESP32 GPIO${gpio} yalnız giriştir; pinMode(OUTPUT) / digitalWrite bu pinde çalışmaz.`,
          `ESP32 GPIO${gpio} is input-only; pinMode(OUTPUT) / digitalWrite does not work on this pin.`,
        ),
        'warning',
        t(
          'GPIO34–39 çıkış sürücüsü olmayan giriş pinleridir; LED/röle için GPIO2, 4, 5, 13–33 arasından birini kullan.',
          'GPIO34–39 are input-only pins without output drivers; use GPIO2, 4, 5, or 13–33 for LEDs/relays.',
        ),
      );
      output = false;
      this.routes.delete(gpio);
    }
    if (this.ledcChannel(gpio) !== null) {
      this.driving.add(gpio);
      this.updatePwm(gpio);
      return;
    }
    this.stopPwm(gpio);
    const idle = this.signalIdle(gpio);
    if (idle !== null) {
      this.driving.add(gpio);
      this.driveRoutedPad(gpio, pin, idle);
      return;
    }
    if (inputOnly && flags & (PIN_PULLUP | PIN_PULLDOWN)) {
      this.warnOnce(
        `no-pull-${gpio}`,
        t(
          `ESP32 GPIO${gpio}'da dahili pull-up/pull-down yoktur; INPUT_PULLUP etkisiz.`,
          `ESP32 GPIO${gpio} has no internal pull-up/pull-down; INPUT_PULLUP has no effect.`,
        ),
        'info',
        t(
          "Bu pinde harici direnç kullan (ör. 3V3'e 10 kΩ) ya da dahili pull-up'ı olan bir GPIO seç.",
          'Use an external resistor on this pin (e.g. 10 kΩ to 3V3) or pick a GPIO with an internal pull-up.',
        ),
      );
    }
    const high = (flags & PIN_LEVEL) !== 0;
    const drives = output && !(flags & PIN_OPEN_DRAIN && high);
    if (drives) pin.drive(high ? ESP32_VCC : 0, OUTPUT_RESISTANCE);
    else if (!inputOnly && flags & PIN_PULLUP) pin.drive(ESP32_VCC, PULL_RESISTANCE);
    else if (!inputOnly && flags & PIN_PULLDOWN) pin.drive(0, PULL_RESISTANCE);
    else pin.release();
    if (output && !(flags & PIN_OPEN_DRAIN)) this.driving.add(gpio);
    else {
      this.driving.delete(gpio);
      this.sendInput(gpio, true);
    }
  }

  private checkPinLimits(name: string, pin: Pin, voltage: number): void {
    if (voltage < -0.5) {
      this.sim.circuit.warn(
        `${this.id}:${name}:negative`,
        t(
          `ESP32 ${name} pinine ${voltage.toFixed(1)} V (negatif) uygulanıyor; izin verilen en düşük −0.3 V. Pin zarar görür.`,
          `ESP32 ${name} pin has ${voltage.toFixed(1)} V (negative) applied; minimum allowed is −0.3 V. The pin will be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "Kaynağın + ve − uçları ters bağlı olabilir: − ucu GND'ye, + ucu (gerekirse bölücüyle) pine gelmeli.",
            'The supply + and − terminals may be reversed: connect − to GND and + (through a divider if needed) to the pin.',
          ),
        },
      );
    }
    const current = Math.abs(pin.current);
    if (current > 0.04) {
      this.sim.circuit.warn(
        `${this.id}:${name}:overcurrent`,
        t(
          `ESP32 ${name} pininden ${(current * 1000).toFixed(0)} mA çekiliyor (sınır 40 mA). Pin zarar görebilir.`,
          `ESP32 ${name} pin drawing ${(current * 1000).toFixed(0)} mA (limit 40 mA). The pin may be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "Çıkış doğrudan GND/3V3'e ya da dirençsiz bir yüke bağlı olabilir. LED için seri ~100–220 Ω direnç, motor/röle için transistör ya da sürücü modülü kullan.",
            'The output may be shorted to GND/3V3 or driving a load without a resistor. Use a ~100–220 Ω series resistor for an LED, or a transistor/driver module for a motor or relay.',
          ),
        },
      );
    }
  }

  private onPinNetChange(gpio: number, pin: Pin): void {
    if (this.bridge === 'connected' && !this.driving.has(gpio)) this.sendInput(gpio, false);
    const voltage = pin.voltage;
    if (Number.isNaN(voltage)) return;
    this.checkPinLimits(pin.name, pin, voltage);
    if (voltage <= MAX_PIN_VOLTAGE) return;
    this.sim.circuit.warn(
      `${this.id}:${pin.name}:overvoltage`,
      t(
        `ESP32 ${pin.name} pinine ${voltage.toFixed(1)} V uygulanıyor: ESP32 3.3 V lojiktir ve pinleri 5 V toleranslı değildir (en fazla ~3.6 V). Pin zarar görebilir.`,
        `ESP32 ${pin.name} pin has ${voltage.toFixed(1)} V applied: ESP32 uses 3.3 V logic and its pins are not 5 V tolerant (max ~3.6 V). The pin may be damaged.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          '5 V çıkışı (Uno/Nano/Mega pini, 5V/VIN hattı, 5 V modül çıkışı) doğrudan ESP32 pinine bağlama: seviye dönüştürücü kullan ' +
            "ya da iki dirençli gerilim bölücü koy (ör. 1 kΩ + 2 kΩ ile 5 V → 3.3 V). Modülü mümkünse 3V3'ten besle.",
          'Do not wire a 5 V output (Uno/Nano/Mega pin, 5V/VIN rail, 5 V module output) directly to an ESP32 pin: use a level shifter ' +
            'or a two-resistor voltage divider (e.g. 1 kΩ + 2 kΩ for 5 V → 3.3 V). Power the module from 3V3 if possible.',
        ),
      },
    );
  }

  /** Tells QEMU the net level of `gpio`; `reply` confirms the level after a pad configuration change. */
  private sendInput(gpio: number, reply: boolean): void {
    const pin = this.gpioPins.get(gpio);
    if (!pin) return;
    const previous = this.sentLevels.get(gpio);
    const level = pin.isHigh(ESP32_VCC, previous ?? false);
    if (!reply && level === previous) return;
    this.sentLevels.set(gpio, level);
    const time = Math.max(0, this.sim.now - this.qemuBase);
    this.send(encodeFrame(MSG_INPUT, gpio, (level ? IN_LEVEL : 0) | (reply ? IN_REPLY : 0), time));
  }

  /** Frames produced during one simulation step leave together, right after it. */
  private send(frame: Uint8Array): void {
    this.outbox.push(frame);
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      const frames = this.outbox;
      this.outbox = [];
      if (!frames.length || !this.host) return;
      const bytes = new Uint8Array(frames.length * frames[0].length);
      frames.forEach((f, i) => bytes.set(f, i * f.length));
      this.host.sendBridge(bytes);
    });
  }

  /** Strapping pins are sampled at power-on; an external circuit pulling them the wrong way changes the boot. */
  private checkStraps(): void {
    for (const strap of this.spec.straps) {
      const pin = this.gpioPins.get(strap.gpio);
      if (!pin || !pin.net || pin.net.pins.length < 2) continue;
      const v = pin.voltage;
      if (Number.isNaN(v)) continue;
      const level = v >= 0.6 * ESP32_VCC ? true : v <= 0.3 * ESP32_VCC ? false : null;
      if (level !== strap.badLevel) continue;
      this.warnOnce(
        `strap-${strap.gpio}`,
        t(
          `${pin.name} (GPIO${strap.gpio}) açılışta ${level ? 'HIGH' : 'LOW'}: bu bir strapping pinidir; gerçek kartta ${strap.effect}. Simülasyon normal açılır.`,
          `${pin.name} (GPIO${strap.gpio}) is ${level ? 'HIGH' : 'LOW'} at boot: this is a strapping pin; on a real board ${strap.effect}. Simulation boots normally.`,
        ),
        'info',
        t(
          'Strapping pinlerini (ESP32: GPIO0, 2, 12, 15; C3: GPIO9) açılışta sürecek devrelerden uzak tut ya da başka bir GPIO kullan.',
          'Keep strapping pins (ESP32: GPIO0, 2, 12, 15; C3: GPIO9) away from circuits that drive them at boot, or use another GPIO.',
        ),
      );
    }
  }

  private warnNoBridge(): void {
    if (![...this.gpioPins.values()].some((pin) => pin.net && pin.net.pins.length > 1)) return;
    this.warnOnce(
      'gpio-bridge',
      t(
        'Bu QEMU sürümünde GPIO köprüsü yok; ESP32 pinleri devreye bağlı değil, yalnız Serial çalışır.',
        'This QEMU build has no GPIO bridge; ESP32 pins are not wired to the circuit, only Serial works.',
      ),
      'warning',
      t(
        "Köprülü QEMU'yu derle: powershell -ExecutionPolicy Bypass -File tools\\build-qemu.ps1 (çıktı tools/qemu-esp32-custom).",
        'Build QEMU with the bridge: powershell -ExecutionPolicy Bypass -File tools\\build-qemu.ps1 (output in tools/qemu-esp32-custom).',
      ),
    );
  }

  private warnOnce(key: string, message: string, level: 'info' | 'warning' | 'error', hint: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.sim.circuit.warn(`${this.id}:${key}`, message, level, { partId: this.id, hint });
  }
}
