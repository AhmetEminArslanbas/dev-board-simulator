import {
  FADE_MARGIN_DB,
  Part,
  PartInputAction,
  PartState,
  RadioFrame,
  RadioNode,
  ScheduledEvent,
  Simulation,
  UartRx,
  UartTx,
  ms,
  t,
} from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

/**
 * The 2.4 GHz air interface is shared with nRF24 and WiFi-class traffic, so the link uses its own hop channel
 * (derived from both addresses, one per direction) instead of real frequency hopping.
 */
const BT_BASE_MHZ = 2402;
const BT_HOP_CHANNELS = 77;
/** Effective radiated power of the tiny PCB antenna (class 2 radios are +4 dBm at the chip); gives the ~10 m class 2 range. */
const BT_TX_POWER_DBM = -7;
const BT_SENSITIVITY_DBM = -80;
const BT_MAX_PAYLOAD = 339;
/** Access code + header + CRC of a DH5 packet, bits. */
const BT_OVERHEAD_BITS = 72 + 54 + 16;
/** Bytes from the host are collected for 6 slots (3.75 ms) and sent as one baseband packet. */
const FLUSH_DELAY = ms(3.75);
const RETRY_DELAY = ms(1.25);
const MAX_RETRIES = 8;
const SCAN_INTERVAL = ms(1000);
const MIN_SUPPLY = 3.0;
const LOGIC_VCC = 3.3;
const TX_RESISTANCE = 100;
const AT_BAUD = 38400;
const AT_REPLY_DELAY = ms(2);
const HC06_COMMAND_GAP = ms(30);
const INBOX_LINES = 10;
const ERROR_REPLY = 'ERROR:(0)\r\n';
const OK_REPLY = 'OK\r\n';
const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600, 1382400];

interface BtPacket {
  kind: 'bt';
  from: string;
  to: string;
  seq: number;
  bytes: number[];
}

const isBtPacket = (p: unknown): p is BtPacket => typeof p === 'object' && p !== null && (p as BtPacket).kind === 'bt';

function hash24(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0) & 0xffffff;
}

/** 12 hex digits: a fixed vendor prefix plus a per-part suffix, so every part gets its own address. */
const makeAddress = (prefix: string, id: string): string => prefix + hash24(id).toString(16).padStart(6, '0');
export const formatAddress = (a: string): string => `${a.slice(0, 4)}:${a.slice(4, 6)}:${a.slice(6)}`;

/** A part that carries a Bluetooth endpoint without being one itself (an ESP32 board). */
export interface BtEndpointHost {
  readonly btEndpoint?: BtEndpoint;
}

/** Every Bluetooth endpoint of the simulation: the parts that are endpoints and those hosted by other parts. */
export function* listBtEndpoints(sim: Simulation): Iterable<BtEndpoint> {
  for (const part of sim.parts.values()) {
    if (part instanceof BtEndpoint) yield part;
    else if ((part as Part & BtEndpointHost).btEndpoint) yield (part as Part & BtEndpointHost).btEndpoint!;
  }
}

/** One end of a Bluetooth Classic link (module or phone): link set-up, reliable byte stream, range check. */
export abstract class BtEndpoint extends Part implements RadioNode {
  extraDistanceM: number;
  readonly btAddress: string;
  readonly rxSensitivityDbm = BT_SENSITIVITY_DBM;
  rxBytes = 0;
  txBytes = 0;

  protected peer: BtEndpoint | null = null;
  private txFreq = 0;
  private rxFreq = 0;
  private outgoing: number[] = [];
  private flushTimer: ScheduledEvent | null = null;
  private scanTimer: ScheduledEvent | null = null;
  private sending = false;
  private seq = 0;
  private lastRxSeq = -1;
  /** Bumped on every link change so callbacks of an old link are ignored. */
  private linkId = 0;

  /** `address` (12 hex digits) overrides the one derived from `addressPrefix` and the id. */
  protected constructor(id: string, type: string, addressPrefix: string, extraDistance: number, address?: string) {
    super(id, type);
    this.btAddress = address ?? makeAddress(addressPrefix, id);
    this.extraDistanceM = extraDistance;
  }

  abstract get btPin(): string;
  /** Name other devices find this endpoint by (empty: not discoverable by name). */
  get btName(): string {
    return '';
  }
  /** Master side: looking for a slave right now (without a link). */
  get isSeeking(): boolean {
    return this.peer === null && this.scanning;
  }
  /** Slave side: ready to accept a connection right now. */
  abstract isAvailableSlave(): boolean;
  /** Master side: this endpoint wants to connect to `slave` (PIN / address rules). */
  protected abstract canInitiateTo(slave: BtEndpoint): boolean;
  /** Master side: should periodically look for a slave. */
  protected abstract get scanning(): boolean;
  protected abstract onPeerBytes(bytes: number[]): void;
  protected onLinked(): void {}
  protected onUnlinked(): void {}

  protected onAttach(): void {
    this.sim.radio.register(this);
  }

  get connected(): boolean {
    return this.peer !== null;
  }

  // --- RadioNode ---

  canReceive(frame: RadioFrame): boolean {
    const p = frame.payload;
    return isBtPacket(p) && this.peer !== null && p.to === this.btAddress && p.from === this.peer.btAddress && frame.freqMHz === this.rxFreq;
  }

  receive(frame: RadioFrame): void {
    const p = frame.payload as BtPacket;
    if (p.seq === this.lastRxSeq) return;
    this.lastRxSeq = p.seq;
    this.rxBytes += p.bytes.length;
    this.onPeerBytes(p.bytes);
  }

  // --- link set-up ---

  protected refreshScan(): void {
    if (this.scanTimer || this.peer || !this.scanning) return;
    this.scanTimer = this.sim.schedule(SCAN_INTERVAL, () => {
      this.scanTimer = null;
      this.tryConnect();
      this.refreshScan();
    });
  }

  protected tryConnect(): boolean {
    if (this.peer || !this.scanning) return false;
    for (const part of listBtEndpoints(this.sim)) {
      if (part !== this && part.isAvailableSlave() && this.canInitiateTo(part) && this.inRange(part)) {
        this.linkTo(part);
        return true;
      }
    }
    return false;
  }

  /** Needs the fade margin on top of the sensitivity so the link is reliable, like the real baseband retransmissions. */
  inRange(slave: BtEndpoint): boolean {
    return this.sim.radio.rssiDbm(slave, this, BT_TX_POWER_DBM, BT_BASE_MHZ) >= BT_SENSITIVITY_DBM + FADE_MARGIN_DB;
  }

  private linkTo(slave: BtEndpoint): void {
    const channel = BT_BASE_MHZ + (hash24(this.btAddress + slave.btAddress) % BT_HOP_CHANNELS);
    this.peer = slave;
    slave.peer = this;
    this.txFreq = slave.rxFreq = channel;
    this.rxFreq = slave.txFreq = channel + 1;
    this.resetLinkState();
    slave.resetLinkState();
    this.onLinked();
    slave.onLinked();
  }

  protected unlink(): void {
    const peer = this.peer;
    if (!peer) return;
    this.peer = null;
    peer.peer = null;
    this.resetLinkState();
    peer.resetLinkState();
    this.onUnlinked();
    peer.onUnlinked();
    this.refreshScan();
    peer.refreshScan();
  }

  private resetLinkState(): void {
    this.linkId++;
    this.sim.cancel(this.flushTimer);
    this.flushTimer = null;
    this.outgoing = [];
    this.sending = false;
    this.seq = 0;
    this.lastRxSeq = -1;
  }

  // --- data ---

  protected sendToPeer(bytes: number[]): void {
    if (!this.peer) return;
    this.outgoing.push(...bytes);
    this.txBytes += bytes.length;
    this.scheduleFlush();
  }

  private scheduleFlush(): void {
    if (this.flushTimer || this.sending) return;
    const linkId = this.linkId;
    this.flushTimer = this.sim.schedule(FLUSH_DELAY, () => {
      this.flushTimer = null;
      if (linkId === this.linkId) this.flush();
    });
  }

  private flush(): void {
    if (this.sending || !this.peer || !this.outgoing.length) return;
    this.sending = true;
    this.seq = (this.seq + 1) & 0xffff;
    this.transmitPacket(this.outgoing.splice(0, BT_MAX_PAYLOAD), this.seq, 0);
  }

  private transmitPacket(bytes: number[], seq: number, attempt: number): void {
    const peer = this.peer;
    if (!peer) return;
    const linkId = this.linkId;
    const packet: BtPacket = { kind: 'bt', from: this.btAddress, to: peer.btAddress, seq, bytes };
    const frame: RadioFrame = { freqMHz: this.txFreq, dataRateBps: 1_000_000, txPowerDbm: BT_TX_POWER_DBM, payload: packet };
    this.sim.radio.transmit(this, frame, (BT_OVERHEAD_BITS + 8 * bytes.length) * 1000, () => {
      if (linkId !== this.linkId) return;
      // The baseband ACK is modelled by looking at what the peer has accepted.
      if (peer.lastRxSeq === seq) {
        this.sending = false;
        if (this.outgoing.length) this.scheduleFlush();
      } else if (attempt + 1 >= MAX_RETRIES) {
        this.unlink();
      } else {
        this.sim.schedule(RETRY_DELAY, () => {
          if (linkId === this.linkId) this.transmitPacket(bytes, seq, attempt + 1);
        });
      }
    });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'extraDistance' && value !== undefined) {
      this.extraDistanceM = Math.min(2000, Math.max(0, value));
    }
  }
}

/** Shared part of HC-05 / HC-06: supply, UART towards the microcontroller, byte bridge to the radio link. */
abstract class BtModule extends BtEndpoint {
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('VCC');
  readonly rxd = this.addPin('RXD');
  readonly txd = this.addPin('TXD');

  protected uartRx!: UartRx;
  protected uartTx!: UartTx;
  protected currentBaud: number;
  private wasPowered = false;

  protected constructor(id: string, type: string, addressPrefix: string, baud: number, extraDistance: number) {
    super(id, type, addressPrefix, extraDistance);
    watchSupply(this, this.vcc, this.gnd, { name: t('Bluetooth modülü', 'Bluetooth module'), max: 6, current: 0.03 });
    this.currentBaud = baud;
    this.vcc.onChange(() => this.onSupplyChange());
    this.gnd.onChange(() => this.onSupplyChange());
  }

  protected abstract readonly moduleName: string;
  protected abstract boot(): void;
  protected abstract onHostByte(byte: number): void;
  protected abstract shutdown(): void;

  protected onAttach(): void {
    super.onAttach();
    this.uartRx = new UartRx(this.sim, this.rxd, this.currentBaud, (b) => this.receiveHostByte(b), LOGIC_VCC);
    this.uartTx = new UartTx(this.sim, this.txd, this.currentBaud, LOGIC_VCC, TX_RESISTANCE);
    this.uartRx.enabled = false;
    this.uartRx.reportBaudMismatch = true;
    this.sim.schedule(0, () => this.onSupplyChange());
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t(`${this.moduleName} modülünün`, `${this.moduleName} module`), 'VCC', '5V');
    });
  }

  private get supply(): number {
    const v = this.vcc.voltage - (this.gnd.voltage || 0);
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && (this.gnd.voltage || 0) < 0.8 ? v : 0;
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  private onSupplyChange(): void {
    if (!this.uartRx) return;
    if (this.powered && !this.wasPowered) {
      this.wasPowered = true;
      this.uartRx.enabled = true;
      this.boot();
    } else if (!this.powered && this.wasPowered) {
      this.wasPowered = false;
      this.unlink();
      this.uartRx.enabled = false;
      this.txd.release();
      this.shutdown();
    }
  }

  protected setBaud(baud: number): void {
    this.currentBaud = baud;
    this.uartRx.baud = baud;
    this.uartTx.baud = baud;
  }

  /** Queues text on TXD; returns the time its last stop bit ends. */
  protected sendToHost(text: string): number {
    let end = this.sim.now;
    for (let i = 0; i < text.length; i++) end = this.uartTx.send(text.charCodeAt(i) & 0xff);
    return end;
  }

  private receiveHostByte(byte: number): void {
    if (this.rxd.voltage > 3.8) this.warnRxdVoltage();
    this.onHostByte(byte);
  }

  private warnRxdVoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:rxd-voltage`,
      t(
        `${this.id}: ${this.moduleName} RXD pini ${this.rxd.voltage.toFixed(1)} V görüyor; modülün veri girişi 3,3 V mantıktır.`,
        `${this.id}: ${this.moduleName} RXD pin sees ${this.rxd.voltage.toFixed(1)} V; the module's data input is 3.3 V logic.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "Kartın TX pinini 1 kΩ + 2 kΩ gerilim bölücüyle RXD'ye bağla (TX → 1 kΩ → RXD, RXD → 2 kΩ → GND). " +
            "Birçok modül 5 V'a kısa süre dayanır ama bu garanti değildir. TXD çıkışı 3,3 V olduğu için 5 V kart tarafından doğru okunur.",
          'Connect the board TX pin to RXD through a 1 kΩ + 2 kΩ voltage divider (TX → 1 kΩ → RXD, RXD → 2 kΩ → GND). ' +
            'Many modules tolerate 5 V briefly, but it is not guaranteed. TXD outputs 3.3 V, which a 5 V board reads reliably.',
        ),
      },
    );
  }

  protected onPeerBytes(bytes: number[]): void {
    for (const b of bytes) this.uartTx.send(b);
  }

  protected abstract get led(): 'off' | 'fast' | 'double' | 'slow' | 'on';

  protected moduleState(): PartState {
    return {
      powered: this.powered,
      connected: this.connected,
      peer: this.peer?.id ?? null,
      address: formatAddress(this.btAddress),
      baud: this.currentBaud,
      led: this.led,
      rxBytes: this.rxBytes,
      txBytes: this.txBytes,
      extraDistance: this.extraDistanceM,
    };
  }
}

export interface Hc05Options {
  name?: string;
  pin?: string;
  role?: 0 | 1;
  baud?: number;
  cmode?: 0 | 1 | 2;
  /** Bind address, 12 hex digits (CMODE=0 master connects only to it). */
  bind?: string;
  extraDistance?: number;
}

interface Hc05Settings {
  name: string;
  pin: string;
  role: 0 | 1;
  cmode: 0 | 1 | 2;
  bind: string;
  baud: number;
  stop: number;
  parity: number;
}

const HC05_DEFAULTS: Hc05Settings = { name: 'HC-05', pin: '1234', role: 0, cmode: 0, bind: '', baud: 9600, stop: 0, parity: 0 };

/**
 * HC-05 Bluetooth serial module. Data mode is a transparent bridge at the configured baud rate (default 9600). KEY/EN
 * HIGH at power-up gives AT mode at 38400 baud; raising EN later gives AT mode at the data baud rate. Master role
 * (ROLE=1) looks for a slave with the same PIN once a second (CMODE=1: any address, CMODE=0: the BIND address).
 * Settings changed with AT commands survive AT+RESET and power cycles for the rest of the simulation but start from
 * the part properties again after a simulation restart. Not modelled: parity/stop bits (the UART is always 8N1),
 * AT+INIT/INQ/PAIR/LINK/CLASS, SPP profile details, and LED timing details beyond the three blink patterns.
 */
export class Hc05 extends BtModule {
  readonly state = this.addPin('STATE');
  readonly en = this.addPin('EN');

  protected readonly moduleName = 'HC-05';
  private settings: Hc05Settings;
  private pendingReset = false;
  private atMode = false;
  /** AT mode entered by raising EN after power-up (EN LOW leaves it again). */
  private atByEdge = false;
  private line = '';

  constructor(id: string, options: Hc05Options = {}) {
    const settings: Hc05Settings = {
      ...HC05_DEFAULTS,
      name: options.name ?? HC05_DEFAULTS.name,
      pin: options.pin ?? HC05_DEFAULTS.pin,
      role: options.role ?? 0,
      cmode: options.cmode ?? 0,
      bind: (options.bind ?? '').toLowerCase(),
      baud: options.baud ?? HC05_DEFAULTS.baud,
    };
    super(id, 'hc05', '98d331', settings.baud, options.extraDistance ?? 0);
    this.settings = { ...settings };
    this.en.onChange(() => this.onEnChange());
  }

  get btPin(): string {
    return this.settings.pin;
  }

  get btName(): string {
    return this.settings.name;
  }

  protected get scanning(): boolean {
    return this.powered && !this.atMode && this.settings.role === 1 && this.settings.cmode !== 2;
  }

  isAvailableSlave(): boolean {
    return this.powered && !this.atMode && this.settings.role === 0 && this.peer === null;
  }

  protected canInitiateTo(slave: BtEndpoint): boolean {
    return slave.btPin === this.settings.pin && (this.settings.cmode === 1 || slave.btAddress === this.settings.bind);
  }

  protected get led(): 'off' | 'fast' | 'double' | 'slow' {
    if (!this.powered) return 'off';
    if (this.atMode) return 'slow';
    return this.peer ? 'double' : 'fast';
  }

  private get enHigh(): boolean {
    return this.en.isHigh(LOGIC_VCC, false);
  }

  // --- power / mode ---

  protected boot(): void {
    this.unlink();
    this.line = '';
    this.atByEdge = false;
    this.atMode = this.enHigh;
    this.setBaud(this.atMode ? AT_BAUD : this.settings.baud);
    this.uartTx.idle();
    this.updateStatePin();
    this.refreshScan();
  }

  protected shutdown(): void {
    this.atMode = false;
    this.state.release();
  }

  private onEnChange(): void {
    if (!this.powered) return;
    if (this.enHigh && !this.atMode) {
      this.unlink();
      this.atMode = true;
      this.atByEdge = true;
      this.line = '';
      this.setBaud(this.settings.baud);
    } else if (!this.enHigh && this.atMode && this.atByEdge) {
      this.atMode = false;
      this.atByEdge = false;
      this.refreshScan();
    }
  }

  protected onLinked(): void {
    this.updateStatePin();
  }

  protected onUnlinked(): void {
    this.updateStatePin();
  }

  private updateStatePin(): void {
    if (!this.powered) this.state.release();
    else this.state.drive(this.peer ? LOGIC_VCC : 0, TX_RESISTANCE);
  }

  // --- host UART ---

  protected onHostByte(byte: number): void {
    if (!this.atMode) {
      this.sendToPeer([byte]);
      return;
    }
    if (byte === 0x0a) {
      const line = this.line;
      this.line = '';
      this.sim.schedule(AT_REPLY_DELAY, () => this.reply(this.execute(line)));
    } else if (byte !== 0x0d && this.line.length < 120) {
      this.line += String.fromCharCode(byte);
    }
  }

  private reply(text: string): void {
    if (text) {
      const end = this.sendToHost(text);
      if (this.pendingReset) this.sim.scheduleAt(end, () => this.boot());
    }
    this.pendingReset = false;
  }

  private execute(raw: string): string {
    const line = raw.trim();
    if (line === '') return '';
    const m = /^AT(?:\+([A-Za-z]+)(\?|=(.*))?)?$/i.exec(line);
    if (!m) return ERROR_REPLY;
    const [, name, suffix, arg] = m;
    if (!name) return OK_REPLY;
    const query = suffix === '?' || suffix === undefined;
    const s = this.settings;
    const answer = (tag: string, value: string | number) => `+${tag}:${value}\r\n${OK_REPLY}`;
    switch (name.toUpperCase()) {
      case 'VERSION':
        return answer('VERSION', '2.0-20100601');
      case 'ADDR':
        return answer('ADDR', formatAddress(this.btAddress));
      case 'STATE':
        return answer('STATE', 'INITIALIZED');
      case 'NAME':
        return this.setting(query, 'NAME', s.name, arg, (v) => {
          if (!v || v.length > 32) return false;
          s.name = v;
          return true;
        });
      case 'PSWD':
      case 'PIN':
        return this.setting(query, name.toUpperCase(), s.pin, arg, (v) => {
          if (!v || v.length > 16) return false;
          s.pin = v;
          return true;
        });
      case 'ROLE':
        return this.setting(query, 'ROLE', s.role, arg, (v) => {
          if (v !== '0' && v !== '1') return false;
          s.role = Number(v) as 0 | 1;
          return true;
        });
      case 'CMODE':
        return this.setting(query, 'CMODE', s.cmode, arg, (v) => {
          if (!/^[012]$/.test(v)) return false;
          s.cmode = Number(v) as 0 | 1 | 2;
          return true;
        });
      case 'BIND':
        return this.setting(query, 'BIND', s.bind ? formatAddress(s.bind) : '0:0:0', arg, (v) => this.setBind(v));
      case 'UART':
        return this.setting(query, 'UART', `${s.baud},${s.stop},${s.parity}`, arg, (v) => this.setUart(v));
      case 'RESET':
        this.pendingReset = true;
        return OK_REPLY;
      case 'ORGL':
        this.settings = { ...HC05_DEFAULTS };
        return OK_REPLY;
      default:
        return ERROR_REPLY;
    }
  }

  /** `AT+X?` answers with the value, `AT+X=v` stores it when `apply` accepts it. */
  private setting(query: boolean, tag: string, value: string | number, arg: string | undefined, apply: (v: string) => boolean): string {
    if (query && arg === undefined) return `+${tag}:${value}\r\n${OK_REPLY}`;
    return arg !== undefined && apply(arg.trim()) ? OK_REPLY : ERROR_REPLY;
  }

  private setBind(value: string): boolean {
    const parts = value.split(/[,:]/);
    if (parts.length !== 3 || !parts.every((p) => /^[0-9a-fA-F]+$/.test(p))) return false;
    const [nap, uap, lap] = parts;
    if (nap.length > 4 || uap.length > 2 || lap.length > 6) return false;
    this.settings.bind = (nap.padStart(4, '0') + uap.padStart(2, '0') + lap.padStart(6, '0')).toLowerCase();
    return true;
  }

  private setUart(value: string): boolean {
    const [baud, stop, parity] = value.split(',').map(Number);
    if (!BAUD_RATES.includes(baud) || (stop !== 0 && stop !== 1) || ![0, 1, 2].includes(parity)) return false;
    Object.assign(this.settings, { baud, stop, parity });
    return true;
  }

  getState(): PartState {
    return {
      ...this.moduleState(),
      mode: !this.powered ? 'off' : this.atMode ? 'at' : 'data',
      name: this.settings.name,
      pin: this.settings.pin,
      role: this.settings.role,
      cmode: this.settings.cmode,
      bind: this.settings.bind,
      statePin: this.state.voltage > 1.5,
    };
  }
}

export interface Hc06Options {
  name?: string;
  pin?: string;
  baud?: number;
  extraDistance?: number;
}

const HC06_BAUD_CODES = '123456789ABC';

/**
 * HC-06 Bluetooth serial module (slave only). AT commands work only while no phone is connected, are sent without line
 * ending and are recognised after a short pause in the byte stream (`AT` -> `OK`, `AT+NAMEx` -> `OKsetname`,
 * `AT+PIN1234` -> `OKsetPIN`, `AT+BAUD4` -> `OK9600`, `AT+VERSION`). Not modelled: AT+PN/PE/PO (parity), 8N1 only.
 */
export class Hc06 extends BtModule {
  protected readonly moduleName = 'HC-06';
  private name: string;
  private pinCode: string;
  private command = '';
  private commandTimer: ScheduledEvent | null = null;

  constructor(id: string, options: Hc06Options = {}) {
    super(id, 'hc06', '98d332', options.baud ?? 9600, options.extraDistance ?? 0);
    this.name = options.name ?? 'linvor';
    this.pinCode = options.pin ?? '1234';
  }

  get btPin(): string {
    return this.pinCode;
  }

  get btName(): string {
    return this.name;
  }

  protected get scanning(): boolean {
    return false;
  }

  isAvailableSlave(): boolean {
    return this.powered && this.peer === null;
  }

  protected canInitiateTo(): boolean {
    return false;
  }

  protected get led(): 'off' | 'fast' | 'on' {
    if (!this.powered) return 'off';
    return this.peer ? 'on' : 'fast';
  }

  protected boot(): void {
    this.command = '';
    this.uartTx.idle();
  }

  protected shutdown(): void {
    this.sim.cancel(this.commandTimer);
    this.commandTimer = null;
  }

  protected onLinked(): void {
    this.command = '';
  }

  protected onHostByte(byte: number): void {
    if (this.peer) {
      this.sendToPeer([byte]);
      return;
    }
    this.command += String.fromCharCode(byte);
    this.sim.cancel(this.commandTimer);
    this.commandTimer = this.sim.schedule(HC06_COMMAND_GAP, () => this.runCommand());
  }

  private runCommand(): void {
    const text = this.command;
    this.command = '';
    this.commandTimer = null;
    if (this.peer || !this.powered) return;
    const baud = /^AT\+BAUD([1-9A-C])$/.exec(text);
    if (text === 'AT') {
      this.sendToHost('OK');
    } else if (text === 'AT+VERSION') {
      this.sendToHost('OKlinvorV1.8');
    } else if (/^AT\+NAME.+$/.test(text)) {
      this.name = text.slice(7, 7 + 20);
      this.sendToHost('OKsetname');
    } else if (/^AT\+PIN\d{4}$/.test(text)) {
      this.pinCode = text.slice(6);
      this.sendToHost('OKsetPIN');
    } else if (baud) {
      const next = BAUD_RATES[HC06_BAUD_CODES.indexOf(baud[1])];
      const end = this.sendToHost(`OK${next}`);
      this.sim.scheduleAt(end, () => this.setBaud(next));
    }
  }

  getState(): PartState {
    return { ...this.moduleState(), name: this.name, pin: this.pinCode };
  }
}

export interface BtPhoneOptions {
  pin?: string;
  /** Text sent once each time the phone connects (empty: nothing). */
  autoSend?: string;
  extraDistance?: number;
}

/**
 * Virtual phone (pinless): connects as master to the first slave module in range with a matching PIN, sends the text
 * typed into the property panel (plus a newline, like a terminal app) and keeps the last 10 received lines.
 */
export class BtPhone extends BtEndpoint {
  private readonly pinCode: string;
  private readonly autoSend: string;
  private lines: string[] = [];
  private partial = '';
  private dropped = 0;

  constructor(id: string, options: BtPhoneOptions = {}) {
    super(id, 'bt-phone', '5c0a5b', options.extraDistance ?? 0);
    this.pinCode = options.pin ?? '1234';
    this.autoSend = options.autoSend ?? '';
  }

  get btPin(): string {
    return this.pinCode;
  }

  protected get scanning(): boolean {
    return this.peer === null;
  }

  isAvailableSlave(): boolean {
    return false;
  }

  protected canInitiateTo(slave: BtEndpoint): boolean {
    return slave.btPin === this.pinCode;
  }

  protected onAttach(): void {
    super.onAttach();
    this.refreshScan();
  }

  protected onLinked(): void {
    if (this.autoSend) this.sendText(this.autoSend);
  }

  protected onPeerBytes(bytes: number[]): void {
    for (const b of bytes) {
      if (b === 0x0a) {
        this.lines.push(this.partial);
        this.lines = this.lines.slice(-INBOX_LINES);
        this.partial = '';
      } else if (b !== 0x0d) {
        this.partial += String.fromCharCode(b);
      }
    }
  }

  private sendText(text: string): void {
    if (!this.peer) this.tryConnect();
    if (!this.peer) {
      this.dropped++;
      return;
    }
    this.sendToPeer(Array.from(new TextEncoder().encode(`${text}\n`)));
  }

  handleInput(action: PartInputAction, value?: number, key?: string, text?: string): void {
    if (action === 'text' && key === 'send' && text !== undefined) this.sendText(text);
    else super.handleInput(action, value, key);
  }

  getState(): PartState {
    const shown = this.partial ? [...this.lines, this.partial] : this.lines;
    return {
      connected: this.connected,
      peer: this.peer?.id ?? null,
      lines: shown.slice(-INBOX_LINES),
      sentBytes: this.txBytes,
      receivedBytes: this.rxBytes,
      dropped: this.dropped,
      extraDistance: this.extraDistanceM,
    };
  }
}
