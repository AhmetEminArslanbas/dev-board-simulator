import { Part, PartState, Pin, ScheduledEvent, Simulation, UartRx, UartTx, ms, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

const LOGIC_VCC = 3.3;
const TX_RESISTANCE = 100;
const MIN_SUPPLY = 2.8;
const MAX_SUPPLY = 3.6;
const DEFAULT_BAUD = 115_200;
const BOOT_DELAY = ms(180);
const REPLY_DELAY = ms(2);
const JOIN_TIME = ms(1200);
const SCAN_TIME = ms(800);
const CONNECT_TIME = ms(120);
const HTTP_TIME = ms(60);
const PEER_LATENCY = ms(8);
const IPD_CHUNK = 1460;
const MAX_CONNECTIONS = 5;
const SEND_LIMIT = 2048;
const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 460800, 921600];
const FIRMWARE = 'AT version:1.2.0.0(Jul  1 2016 20:04:45)\r\nSDK version:1.5.4.1(39cb9a32)\r\nai-thinker Technology Co. Ltd.\r\nDec  2 2016 14:21:16';
const BOOT_BANNER = ' ets Jan  8 2013,rst cause:2, boot mode:(3,6)\r\n\r\nload 0x40100000, len 1396, room 16\r\ntail 4\r\nchksum 0x89\r\nready\r\n';

export interface Esp01Options {
  /** Virtual access points as "ssid:password;ssid2:password2" (empty password = open network). */
  networks?: string;
}

interface AccessPoint {
  ssid: string;
  password: string;
  rssi: number;
  channel: number;
  mac: string;
}

interface Connection {
  id: number;
  host: string;
  port: number;
  /** Other ESP-01 at the far end; null for the built-in web server. */
  peer: { esp: Esp01; id: number } | null;
  request: string;
}

/** Shared virtual LAN of a simulation: hands out IP addresses and lets ESP-01 modules find each other. */
class VirtualLan {
  private readonly nodes = new Map<string, Esp01>();
  private next = 100;

  join(esp: Esp01): string {
    const ip = `192.168.1.${this.next++}`;
    this.nodes.set(ip, esp);
    return ip;
  }

  leave(ip: string): void {
    this.nodes.delete(ip);
  }

  find(ip: string): Esp01 | undefined {
    return this.nodes.get(ip);
  }
}

const lans = new WeakMap<Simulation, VirtualLan>();
const lanOf = (sim: Simulation): VirtualLan => {
  let lan = lans.get(sim);
  if (!lan) lans.set(sim, (lan = new VirtualLan()));
  return lan;
};

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const macOf = (seed: string, prefix = 'a0:20:a6'): string => {
  const h = hash(seed);
  return [prefix, (h >> 16) & 0xff, (h >> 8) & 0xff, h & 0xff].map((v) => (typeof v === 'number' ? v.toString(16).padStart(2, '0') : v)).join(':');
};

function parseNetworks(text: string): AccessPoint[] {
  return text
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const colon = entry.indexOf(':');
      const ssid = colon < 0 ? entry : entry.slice(0, colon);
      return { ssid, password: colon < 0 ? '' : entry.slice(colon + 1), rssi: -42 - i * 9, channel: 1 + ((i * 5) % 11), mac: macOf(ssid, 'c4:6e:1f') };
    });
}

/** Splits `"a","b",5` style AT arguments; quoted values lose their quotes. */
function parseArgs(text: string): string[] {
  const args: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      args.push(current);
      current = '';
    } else current += ch;
  }
  if (text.length > 0) args.push(current);
  return args;
}

const isIpv4 = (host: string): boolean => /^\d{1,3}(\.\d{1,3}){3}$/.test(host);

/** Response of the built-in virtual internet to one HTTP request. */
function httpResponse(host: string, request: string): string {
  const path = /^[A-Z]+ (\S+)/.exec(request)?.[1] ?? '/';
  const json = host === 'api.example' || path.startsWith('/api');
  let status = '200 OK';
  let type = 'text/html';
  let body = `<html><head><title>${host}</title></head><body><h1>Merhaba!</h1><p>Sanal sunucu: ${host}</p></body></html>`;
  if (json) {
    type = 'application/json';
    body = '{"status":"ok","temperature":23.5,"humidity":41,"source":"virtual-api"}';
  } else if (path !== '/' && !path.startsWith('/index')) {
    status = '404 Not Found';
    body = '<html><body><h1>404</h1></body></html>';
  }
  return `HTTP/1.1 ${status}\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`;
}

/**
 * ESP-01 (ESP8266) running AT firmware 1.x on a UART (default 115200 8N1): AT, RST, GMR, CWMODE, CWLAP, CWJAP, CWQAP,
 * CIFSR, CIPMUX, CIPSTART (TCP), CIPSEND, CIPCLOSE, CIPSERVER, CIPSTATUS, UART_DEF/UART_CUR, ATE0/ATE1. No real network:
 * connections go to a built-in web server (`api.example` or `/api...` answers JSON, other hosts HTML) or to another
 * ESP-01 in the same simulation (CIPSERVER on the far side). Not modelled: UDP, TLS, SoftAP clients, transparent
 * mode, CIPSTA/CWSAP/CWDHCP, firmware update, the 74880 baud ROM boot text (the banner is sent at the UART baud).
 */
export class Esp01 extends Part {
  readonly tx = this.addPin('TX');
  readonly rx = this.addPin('RX');
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly chPd = this.addPin('CH_PD');
  readonly rst = this.addPin('RST');
  readonly gpio0 = this.addPin('GPIO0');
  readonly gpio2 = this.addPin('GPIO2');

  private readonly accessPoints: AccessPoint[];
  private readonly mac: string;
  private uartRx!: UartRx;
  private uartTx!: UartTx;
  private baud = DEFAULT_BAUD;
  private booted = false;
  private epoch = 0;
  private line = '';
  private echo = true;
  private mode = 3;
  private mux = false;
  private ip = '';
  private ssid = '';
  private busy = false;
  private serverPort = 0;
  private connections = new Map<number, Connection>();
  private sending: { conn: Connection; remaining: number; data: number[] } | null = null;
  private pendingTimers: ScheduledEvent[] = [];
  private txBytes = 0;
  private rxBytes = 0;
  private warnedSoftSerial = false;

  constructor(id: string, options: Esp01Options = {}) {
    super(id, 'esp01');
    watchSupply(this, this.vcc, this.gnd, { name: 'ESP-01', max: Infinity, current: 0.08 });
    this.accessPoints = parseNetworks(options.networks ?? 'HomeWiFi:12345678;GuestNet:');
    this.mac = macOf(id);
    this.vcc.onChange(() => this.refreshPower());
    this.gnd.onChange(() => this.refreshPower());
    this.chPd.onChange(() => this.refreshPower());
    this.rst.onChange(() => this.refreshPower());
  }

  protected onAttach(): void {
    this.uartRx = new UartRx(this.sim, this.rx, this.baud, (b) => this.onHostByte(b), LOGIC_VCC);
    this.uartTx = new UartTx(this.sim, this.tx, this.baud, LOGIC_VCC, TX_RESISTANCE);
    this.uartRx.enabled = false;
    this.uartRx.reportBaudMismatch = true;
    this.sim.schedule(0, () => this.refreshPower());
    this.sim.schedule(ms(10), () => this.checkWiring());
  }

  // --- power ---

  private get supply(): number {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && g < 0.8 ? v : 0;
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  private get enabled(): boolean {
    return this.powered && this.chPd.isHigh(LOGIC_VCC, false) && this.rst.isHigh(LOGIC_VCC, true);
  }

  getState(): PartState {
    return {
      powered: this.powered,
      running: this.booted,
      mode: this.mode,
      ssid: this.ssid,
      ip: this.ip,
      baud: this.baud,
      mux: this.mux,
      connections: this.connections.size,
      serverPort: this.serverPort,
      txBytes: this.txBytes,
      rxBytes: this.rxBytes,
    };
  }

  private checkWiring(): void {
    if (!this.powered) {
      warnUnpowered(this, t('ESP-01 modülünün', 'ESP-01 module'), 'VCC', '3.3V');
      return;
    }
    if (this.supply > MAX_SUPPLY) {
      this.sim.circuit.warn(
        `${this.id}:overvoltage`,
        t(
          `${this.id}: ESP-01 VCC pini ${this.supply.toFixed(1)} V görüyor; ESP8266 3,3 V ile çalışır (en çok 3,6 V). Gerçek modül zarar görür.`,
          `${this.id}: ESP-01 VCC pin sees ${this.supply.toFixed(1)} V; ESP8266 runs at 3.3 V (max 3.6 V). A real module will be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "VCC pinini kartın 3.3V pinine bağla, 5V'a değil (3.3V pini az akım verir; Wi-Fi gönderirken 200 mA'e çıkabilir, ayrı 3.3 V regülatör ya da AMS1117 adaptör kullan). " +
              "Kartın TX çıkışını 1 kΩ + 2 kΩ gerilim bölücüyle ESP-01 RX'e bağla.",
            'Connect VCC to the board\'s 3.3V pin, not 5V (the 3.3V pin supplies limited current; Wi-Fi transmit can draw up to 200 mA, so use a separate 3.3 V regulator or AMS1117 adapter). ' +
              'Connect the board TX output to ESP-01 RX through a 1 kΩ + 2 kΩ voltage divider.',
          ),
        },
      );
    }
    if (this.chPd.floating) {
      this.sim.circuit.warn(
        `${this.id}:chpd`,
        t(
          `${this.id}: CH_PD (EN) pini boşta; ESP-01 etkinleşmiyor ve AT komutlarına yanıt vermiyor.`,
          `${this.id}: CH_PD (EN) pin is floating; ESP-01 will not enable or respond to AT commands.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            "CH_PD pinini 3.3V'a bağla (tercihen 10 kΩ pull-up ile). RST boş kalabilir; GPIO0 ve GPIO2 açılışta HIGH ya da boşta olmalı.",
            'Connect CH_PD to 3.3V (preferably via a 10 kΩ pull-up). RST can stay floating; GPIO0 and GPIO2 must be HIGH or floating at boot.',
          ),
        },
      );
    }
  }

  private refreshPower(): void {
    if (!this.uartRx) return;
    if (this.supply > MAX_SUPPLY) this.checkWiring();
    if (this.enabled && !this.booted) this.boot();
    else if (!this.enabled && this.booted) this.shutdown();
  }

  private boot(): void {
    const flashMode = !this.gpio0.isHigh(LOGIC_VCC, true);
    const bootFail = !this.gpio2.isHigh(LOGIC_VCC, true);
    if (flashMode || bootFail) {
      this.warnBootPins(flashMode);
      return;
    }
    this.booted = true;
    const epoch = ++this.epoch;
    this.uartRx.enabled = true;
    this.uartTx.idle();
    this.line = '';
    this.later(BOOT_DELAY, epoch, () => this.print(BOOT_BANNER));
  }

  private shutdown(): void {
    this.booted = false;
    this.epoch++;
    this.uartRx.enabled = false;
    this.tx.release();
    this.resetSession();
  }

  private resetSession(): void {
    this.leaveNetwork();
    this.connections.clear();
    this.sending = null;
    this.serverPort = 0;
    this.mux = false;
    this.busy = false;
    this.line = '';
    for (const timer of this.pendingTimers) this.sim.cancel(timer);
    this.pendingTimers = [];
  }

  private warnBootPins(flashMode: boolean): void {
    this.sim.circuit.warn(
      `${this.id}:boot-pins`,
      flashMode
        ? t(
            `${this.id}: GPIO0 açılışta LOW; ESP-01 yazılım yükleme (flash) modunda, AT firmware çalışmıyor.`,
            `${this.id}: GPIO0 is LOW at boot; ESP-01 is in flash mode and AT firmware is not running.`,
          )
        : t(
            `${this.id}: GPIO2 açılışta LOW; ESP-01 açılamıyor.`,
            `${this.id}: GPIO2 is LOW at boot; ESP-01 cannot boot.`,
          ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "Normal çalışmada GPIO0 ve GPIO2 pinleri HIGH (3.3V) ya da boşta olmalı. GPIO0'ı yalnızca firmware yüklerken GND'ye çek.",
          'For normal operation, GPIO0 and GPIO2 must be HIGH (3.3V) or floating. Pull GPIO0 to GND only when flashing firmware.',
        ),
      },
    );
  }

  // --- helpers ---

  private later(delay: number, epoch: number, action: () => void): void {
    const event = this.sim.schedule(delay, () => {
      this.pendingTimers = this.pendingTimers.filter((t) => t !== event);
      if (epoch === this.epoch) action();
    });
    this.pendingTimers.push(event);
  }

  /** Queues text on TX; returns the time its last stop bit ends. */
  private print(text: string): number {
    let end = this.sim.now;
    for (let i = 0; i < text.length; i++) end = this.uartTx.send(text.charCodeAt(i) & 0xff);
    this.txBytes += text.length;
    return end;
  }

  private reply(text: string, delay = REPLY_DELAY): void {
    this.later(delay, this.epoch, () => this.print(text));
  }

  private ok(extra = ''): void {
    this.reply(`${extra}\r\nOK\r\n`);
  }

  private error(extra = ''): void {
    this.reply(`${extra}\r\nERROR\r\n`);
  }

  // --- host UART ---

  private onHostByte(byte: number): void {
    this.rxBytes++;
    if (this.rx.voltage > 3.8) this.warnRxVoltage();
    if (this.sending) {
      this.collectSendData(byte);
      return;
    }
    if (this.echo) this.print(String.fromCharCode(byte));
    if (byte === 0x0a) {
      const text = this.line.trim();
      this.line = '';
      if (text) this.handleLine(text);
    } else if (byte !== 0x0d) {
      this.line += String.fromCharCode(byte);
    }
  }

  private warnRxVoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:rx-voltage`,
      t(
        `${this.id}: ESP-01 RX pini ${this.rx.voltage.toFixed(1)} V görüyor; ESP8266 girişi 3,3 V mantıktır.`,
        `${this.id}: ESP-01 RX pin sees ${this.rx.voltage.toFixed(1)} V; ESP8266 input is 3.3 V logic.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "Kartın TX pinini 1 kΩ + 2 kΩ gerilim bölücüyle ESP-01 RX'e bağla (TX → 1 kΩ → RX, RX → 2 kΩ → GND). Kısa süre dayanabilir ama garanti değildir.",
          'Connect the board TX pin to ESP-01 RX through a 1 kΩ + 2 kΩ voltage divider (TX → 1 kΩ → RX, RX → 2 kΩ → GND). It may tolerate 5 V briefly, but it is not guaranteed.',
        ),
      },
    );
  }

  private warnSoftSerial(): void {
    if (this.warnedSoftSerial || this.baud < 57_600) return;
    const hostPin = this.rx.net?.pins.find((p: Pin) => p.owner !== this && (p.owner as Part).type?.startsWith('arduino-'));
    if (!hostPin || ['0', '1', '14', '15', '16', '17', '18', '19'].includes(hostPin.name)) return;
    this.warnedSoftSerial = true;
    this.sim.circuit.warn(
      `${this.id}:softserial`,
      t(
        `${this.id}: ESP-01 ${this.baud} baud ile ${hostPin.id} pinine bağlı; Uno SoftwareSerial bu hızda güvenilir değil (karakter kaybı).`,
        `${this.id}: ESP-01 is connected to ${hostPin.id} at ${this.baud} baud; Uno SoftwareSerial is unreliable at this speed (dropped characters).`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          'Donanım seri portunu kullan (pin 0/1; yüklerken ESP-01 bağlantısını sök) ya da Serial.begin(115200) ile "AT+UART_DEF=9600,8,1,0,0" gönderip ' +
            "SoftwareSerial'ı 9600'a düşür (Mega'da Serial1/2/3 kullan).",
          'Use the hardware serial port (pins 0/1; disconnect ESP-01 while uploading) or send "AT+UART_DEF=9600,8,1,0,0" at Serial.begin(115200) ' +
            'to lower SoftwareSerial to 9600 baud (use Serial1/2/3 on Mega).',
        ),
      },
    );
  }

  // --- AT command interpreter ---

  private handleLine(line: string): void {
    this.warnSoftSerial();
    if (!/^AT/i.test(line)) return this.error();
    if (this.busy) return this.reply('\r\nbusy p...\r\n');
    const body = line.slice(2);
    if (body === '') return this.ok();
    const match = /^([+A-Za-z_0-9]+?)(\?|=(.*))?$/.exec(body);
    if (!match) return this.error();
    const name = match[1].toUpperCase();
    const query = match[2] === '?';
    const args = match[3] !== undefined ? parseArgs(match[3]) : null;
    this.dispatch(name, query, args);
  }

  private dispatch(name: string, query: boolean, args: string[] | null): void {
    const base = name.replace(/_(CUR|DEF)$/, '');
    switch (base) {
      case 'E0':
      case 'E1':
        this.echo = base === 'E1';
        return this.ok();
      case '+RST':
        return this.restart();
      case '+GMR':
        return this.ok(`\r\n${FIRMWARE}\r\n`);
      case '+CWMODE':
        return this.cmdMode(query, args);
      case '+CWLAP':
        return this.cmdScan();
      case '+CWJAP':
        return this.cmdJoin(query, args);
      case '+CWQAP':
        this.leaveNetwork();
        return this.ok();
      case '+CIFSR':
        return this.cmdAddresses();
      case '+CIPMUX':
        return this.cmdMux(query, args);
      case '+CIPSTART':
        return this.cmdConnect(args);
      case '+CIPSEND':
        return this.cmdSend(args);
      case '+CIPCLOSE':
        return this.cmdClose(args);
      case '+CIPSERVER':
        return this.cmdServer(args);
      case '+CIPSTATUS':
        return this.cmdStatus();
      case '+UART':
        return this.cmdUart(args);
      default:
        return this.error();
    }
  }

  private restart(): void {
    this.resetSession();
    this.epoch++;
    this.print('\r\nOK\r\n');
    this.later(ms(250), this.epoch, () => this.print(BOOT_BANNER));
  }

  private cmdMode(query: boolean, args: string[] | null): void {
    if (query) return this.ok(`+CWMODE:${this.mode}\r\n`);
    const mode = Number(args?.[0]);
    if (!args || ![1, 2, 3].includes(mode)) return this.error();
    this.mode = mode;
    if (mode === 2) this.leaveNetwork();
    this.ok();
  }

  private get stationMode(): boolean {
    return this.mode === 1 || this.mode === 3;
  }

  private cmdScan(): void {
    if (!this.stationMode) return this.error();
    this.busy = true;
    this.later(SCAN_TIME, this.epoch, () => {
      this.busy = false;
      const lines = this.accessPoints.map((ap) => `+CWLAP:(${ap.password ? 3 : 0},"${ap.ssid}",${ap.rssi},"${ap.mac}",${ap.channel})\r\n`);
      this.print(`${lines.join('')}\r\nOK\r\n`);
    });
  }

  private cmdJoin(query: boolean, args: string[] | null): void {
    if (query) {
      const ap = this.accessPoints.find((a) => a.ssid === this.ssid);
      if (!this.ip || !ap) return this.ok('No AP\r\n');
      return this.ok(`+CWJAP:"${ap.ssid}","${ap.mac}",${ap.channel},${ap.rssi}\r\n`);
    }
    if (!this.stationMode || !args || args.length < 1) return this.error();
    const [ssid, password = ''] = args;
    const ap = this.accessPoints.find((a) => a.ssid === ssid);
    this.busy = true;
    this.leaveNetwork();
    this.later(JOIN_TIME, this.epoch, () => {
      this.busy = false;
      if (!ap) return void this.print('+CWJAP:3\r\n\r\nFAIL\r\n');
      if (ap.password && ap.password !== password) return void this.print('+CWJAP:2\r\n\r\nFAIL\r\n');
      this.ssid = ssid;
      this.ip = lanOf(this.sim).join(this);
      this.print('WIFI CONNECTED\r\nWIFI GOT IP\r\n\r\nOK\r\n');
    });
  }

  private leaveNetwork(): void {
    if (this.ip) lanOf(this.sim).leave(this.ip);
    for (const conn of [...this.connections.values()]) this.dropConnection(conn, false);
    this.ip = '';
    this.ssid = '';
  }

  private cmdAddresses(): void {
    const lines: string[] = [];
    if (this.mode === 2 || this.mode === 3) lines.push('+CIFSR:APIP,"192.168.4.1"', `+CIFSR:APMAC,"${macOf(this.id, 'a2:20:a6')}"`);
    if (this.stationMode) lines.push(`+CIFSR:STAIP,"${this.ip || '0.0.0.0'}"`, `+CIFSR:STAMAC,"${this.mac}"`);
    this.ok(`${lines.join('\r\n')}\r\n`);
  }

  private cmdMux(query: boolean, args: string[] | null): void {
    if (query) return this.ok(`+CIPMUX:${this.mux ? 1 : 0}\r\n`);
    const value = Number(args?.[0]);
    if (!args || (value !== 0 && value !== 1) || this.connections.size > 0) return this.error();
    if (value === 0 && this.serverPort) return this.error();
    this.mux = value === 1;
    this.ok();
  }

  private cmdStatus(): void {
    const status = !this.ip ? 5 : this.connections.size > 0 ? 3 : 2;
    const lines = [...this.connections.values()].map((c) => `+CIPSTATUS:${c.id},"TCP","${c.host}",${c.port},${c.peer && c.peer.esp.serverPort === c.port ? 0 : 1}\r\n`);
    this.ok(`STATUS:${status}\r\n${lines.join('')}`);
  }

  private cmdUart(args: string[] | null): void {
    const baud = Number(args?.[0]);
    if (!args || !BAUD_RATES.includes(baud)) return this.error();
    this.later(REPLY_DELAY, this.epoch, () => {
      const end = this.print('\r\nOK\r\n');
      this.sim.scheduleAt(end, () => this.setBaud(baud));
    });
  }

  private setBaud(baud: number): void {
    this.baud = baud;
    this.uartRx.baud = baud;
    this.uartTx.baud = baud;
  }

  // --- TCP ---

  private cmdConnect(args: string[] | null): void {
    if (!this.ip || !args) return this.error();
    const offset = this.mux ? 1 : 0;
    const id = this.mux ? Number(args[0]) : 0;
    const [type, host, portText] = args.slice(offset);
    const port = Number(portText);
    if (this.mux && (!Number.isInteger(id) || id < 0 || id >= MAX_CONNECTIONS)) return this.error();
    if (type !== 'TCP' || !host || !Number.isInteger(port) || port < 1 || port > 65535) return this.error();
    const prefix = this.mux ? `${id},` : '';
    if (this.connections.has(id)) return this.reply(`${prefix}ALREADY CONNECTED\r\n\r\nERROR\r\n`);
    if (!isIpv4(host) && !host.includes('.')) return this.later(CONNECT_TIME, this.epoch, () => void this.print('DNS Fail\r\n\r\nERROR\r\n'));
    this.busy = true;
    this.later(CONNECT_TIME, this.epoch, () => {
      this.busy = false;
      const conn: Connection = { id, host, port, peer: null, request: '' };
      const remote = lanOf(this.sim).find(host);
      if (remote && remote !== this) {
        const remoteId = remote.acceptIncoming(this, conn, port);
        if (remoteId < 0) return void this.print(`${prefix}CLOSED\r\n\r\nERROR\r\n`);
        conn.peer = { esp: remote, id: remoteId };
      } else if (remote === this || (port !== 80 && port !== 8080)) {
        return void this.print('ERROR\r\nCLOSED\r\n');
      }
      this.connections.set(id, conn);
      this.print(`${prefix}CONNECT\r\n\r\nOK\r\n`);
    });
  }

  /** Called on the server side when another ESP-01 connects; returns the local connection id or -1. */
  private acceptIncoming(client: Esp01, clientConn: Connection, port: number): number {
    if (!this.booted || !this.mux || this.serverPort !== port) return -1;
    let id = 0;
    while (this.connections.has(id)) id++;
    if (id >= MAX_CONNECTIONS) return -1;
    this.connections.set(id, { id, host: client.ip, port: 0, peer: { esp: client, id: clientConn.id }, request: '' });
    this.print(`${id},CONNECT\r\n`);
    return id;
  }

  private cmdSend(args: string[] | null): void {
    if (!args || args.length === 0) return this.error();
    const id = this.mux ? Number(args[0]) : 0;
    const length = Number(args[this.mux ? 1 : 0]);
    const conn = this.connections.get(id);
    if (!conn) return this.reply('link is not valid\r\n\r\nERROR\r\n');
    if (!Number.isInteger(length) || length < 1 || length > SEND_LIMIT) return this.error();
    this.later(REPLY_DELAY, this.epoch, () => {
      this.print('\r\nOK\r\n> ');
      this.sending = { conn, remaining: length, data: [] };
    });
  }

  private collectSendData(byte: number): void {
    const job = this.sending!;
    job.data.push(byte);
    if (--job.remaining > 0) return;
    this.sending = null;
    const { conn, data } = job;
    if (!this.connections.has(conn.id)) return void this.reply('\r\nSEND FAIL\r\n');
    this.reply(`\r\nRecv ${data.length} bytes\r\n\r\nSEND OK\r\n`);
    this.transmit(conn, data);
  }

  private transmit(conn: Connection, data: number[]): void {
    const epoch = this.epoch;
    if (conn.peer) {
      const { esp, id } = conn.peer;
      this.later(PEER_LATENCY, epoch, () => esp.receiveData(id, data));
      return;
    }
    conn.request += String.fromCharCode(...data);
    if (!conn.request.includes('\r\n\r\n')) return;
    const text = conn.request;
    conn.request = '';
    const response = httpResponse(conn.host, text);
    this.later(HTTP_TIME, epoch, () => {
      if (!this.connections.has(conn.id)) return;
      this.deliver(conn.id, Array.from(response, (c) => c.charCodeAt(0)));
      this.dropConnection(conn, true);
    });
  }

  private receiveData(id: number, data: number[]): void {
    if (this.booted && this.connections.has(id)) this.deliver(id, data);
  }

  private deliver(id: number, data: number[]): void {
    for (let i = 0; i < data.length; i += IPD_CHUNK) {
      const chunk = data.slice(i, i + IPD_CHUNK);
      const head = this.mux ? `+IPD,${id},${chunk.length}:` : `+IPD,${chunk.length}:`;
      this.print(head + String.fromCharCode(...chunk));
    }
  }

  private cmdClose(args: string[] | null): void {
    const id = this.mux ? Number(args?.[0]) : 0;
    const conn = this.connections.get(id);
    if (!conn) return this.reply('link is not valid\r\n\r\nERROR\r\n');
    this.dropConnection(conn, false, true);
  }

  /** Removes a connection, notifies the far ESP and prints CLOSED (`withOk` adds the command reply). */
  private dropConnection(conn: Connection, announce: boolean, withOk = false): void {
    this.connections.delete(conn.id);
    const prefix = this.mux ? `${conn.id},` : '';
    if (conn.peer) conn.peer.esp.remoteClosed(conn.peer.id);
    if (withOk) this.reply(`${prefix}CLOSED\r\n\r\nOK\r\n`);
    else if (announce) this.print(`${prefix}CLOSED\r\n`);
  }

  private remoteClosed(id: number): void {
    const conn = this.connections.get(id);
    if (!conn || !this.booted) return;
    this.connections.delete(id);
    this.print(`${this.mux ? `${id},` : ''}CLOSED\r\n`);
  }

  private cmdServer(args: string[] | null): void {
    const enable = Number(args?.[0]);
    if (!args || (enable !== 0 && enable !== 1) || !this.mux) return this.error();
    if (enable === 1) {
      const port = args[1] === undefined ? 333 : Number(args[1]);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return this.error();
      this.serverPort = port;
    } else {
      this.serverPort = 0;
    }
    this.ok();
  }
}
