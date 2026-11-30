import { NS_PER_S, Part, PartInputAction, PartState, Pin, RadioFrame, RadioNode, ScheduledEvent, UartRx, UartTx, ms, t } from '@sim/core';
import { hasSource, warnUnpowered, watchLogicInputs, watchSupply } from './diagnostics';

const LOGIC_HIGH = 3.3;
const TX_RESISTANCE = 100;
const MIN_SUPPLY = 2.3;
const SUBPACKET_BYTES = 58;
const OVERHEAD_BYTES = 8; // preamble, sync word, header and CRC around the payload
const POWER_ON_BUSY = ms(30);
const MODE_SWITCH_BUSY = ms(2);
const CONFIG_BAUD = 9600;
const CONFIG_GAP = ms(30);
const BAUD_RATES = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
const AIR_RATES = [300, 1200, 2400, 4800, 9600, 19200, 19200, 19200];
const SENSITIVITY_DBM = [-147, -145, -142, -140, -138, -136, -136, -136];
const TX_POWER_DBM = [30, 27, 24, 21];
const WAKE_UP_MS = [250, 500, 750, 1000, 1250, 1500, 1750, 2000];
const VERSION_REPLY = [0xc3, 0x32, 0x20, 0x12];
const DEFAULT_PARAMS = [0x00, 0x00, 0x1a, 0x17, 0x44]; // ADDH ADDL SPED CHAN OPTION

type E32Mode = 0 | 1 | 2 | 3;

interface E32Packet {
  kind: 'e32';
  senderAddress: number;
  /** Fixed-transmission target (ADDH:ADDL), or null in transparent mode (the sender's own address is the target). */
  target: number | null;
  data: number[];
  wakeUp: boolean;
}

const isE32Packet = (p: unknown): p is E32Packet => !!p && (p as E32Packet).kind === 'e32';

/**
 * EBYTE E32 (SX127x based, e.g. E32-433T30D) UART LoRa module. M0/M1 select normal (00), wake-up (01), power-saving
 * (10) and sleep/configuration (11) mode. In sleep mode it answers the C1 C1 C1 (read parameters), C3 C3 C3 (version)
 * and C4 C4 C4 (reset) commands and stores C0/C2 parameter writes (always 9600 8N1). In the other modes bytes from RXD
 * go on the air in sub-packets of up to 58 bytes (UART gap = end of packet) and arrive on every module with the same
 * channel, air data rate and address; fixed transmission (OPTION bit 7) prefixes ADDH ADDL CHAN, and address 0xFFFF
 * is broadcast. AUX is low while the module is busy (power-up, mode switch, buffering, on the air, writing to UART).
 * Not modelled: UART parity settings (8N1 only), the module's wake-up preamble when the receiver sleeps, FEC.
 */
export class E32 extends Part implements RadioNode {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly m0 = this.addPin('M0');
  readonly m1 = this.addPin('M1');
  readonly rxd = this.addPin('RXD');
  readonly txd = this.addPin('TXD');
  readonly aux = this.addPin('AUX');
  extraDistanceM: number;
  readonly params = [...DEFAULT_PARAMS];

  private uartRx!: UartRx;
  private uartTx!: UartTx;
  private mode: E32Mode = 0;
  private wasPowered = false;
  private busyUntil = 0;
  private uartBusyUntil = 0;
  private auxTimer: ScheduledEvent | null = null;
  private gapTimer: ScheduledEvent | null = null;
  private pending: number[] = [];
  private config: number[] = [];
  private airBusy = false;
  private queue: number[][] = [];
  sentPackets = 0;
  receivedPackets = 0;

  constructor(id: string, extraDistance = 0) {
    super(id, 'e32');
    watchSupply(this, this.vcc, this.gnd, { name: 'E32', max: Infinity, current: 0.012 });
    watchLogicInputs(this, [this.rxd, this.m0, this.m1], 'E32');
    this.extraDistanceM = extraDistance;
    for (const pin of [this.vcc, this.gnd]) pin.onChange(() => this.onSupply());
    for (const pin of [this.m0, this.m1]) pin.onChange(() => this.onModePins());
  }

  protected onAttach(): void {
    this.uartRx = new UartRx(this.sim, this.rxd, CONFIG_BAUD, (byte) => this.onUartByte(byte), LOGIC_HIGH);
    this.uartTx = new UartTx(this.sim, this.txd, CONFIG_BAUD, LOGIC_HIGH, TX_RESISTANCE);
    this.sim.radio.register(this);
    this.sim.schedule(0, () => this.onSupply());
    this.sim.schedule(ms(20), () => {
      if (!this.powered) warnUnpowered(this, t('E32 modülünün', 'E32 module'), 'VCC', t('5V (ya da 3.3V)', '5V (or 3.3V)'));
    });
  }

  get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && v >= MIN_SUPPLY && g < 0.8;
  }

  get address(): number {
    return (this.params[0] << 8) | this.params[1];
  }

  get channel(): number {
    return this.params[3] & 0x1f;
  }

  get fixedTransmission(): boolean {
    return (this.params[4] & 0x80) !== 0;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'extraDistance' && value !== undefined) this.extraDistanceM = Math.min(100_000, Math.max(0, value));
  }

  getState(): PartState {
    return {
      powered: this.powered,
      mode: this.mode,
      address: this.address,
      channel: this.channel,
      airRate: this.airRate,
      baud: this.uartBaud,
      aux: this.auxHigh,
      sent: this.sentPackets,
      received: this.receivedPackets,
    };
  }

  private get auxHigh(): boolean {
    return this.powered && this.sim.now >= Math.max(this.busyUntil, this.uartBusyUntil) && !this.airBusy && this.pending.length === 0;
  }

  private get airRate(): number {
    return AIR_RATES[this.params[2] & 7];
  }

  private get uartBaud(): number {
    return this.mode === 3 ? CONFIG_BAUD : BAUD_RATES[(this.params[2] >> 3) & 7];
  }

  // --- RadioNode ---

  get rxSensitivityDbm(): number {
    return SENSITIVITY_DBM[this.params[2] & 7];
  }

  canReceive(frame: RadioFrame): boolean {
    const p = frame.payload;
    if (!isE32Packet(p) || !this.powered || this.mode === 3 || this.airBusy) return false;
    if (this.mode === 2 && !p.wakeUp) return false;
    if (frame.freqMHz !== 410 + this.channel || frame.dataRateBps !== this.airRate) return false;
    const target = p.target ?? p.senderAddress;
    return target === this.address || target === 0xffff || this.address === 0xffff;
  }

  receive(frame: RadioFrame): void {
    const p = frame.payload as E32Packet;
    this.receivedPackets++;
    this.setAux();
    this.sendToUart(p.data);
  }

  // --- supply and mode pins ---

  private onSupply(): void {
    if (!this.uartTx) return;
    const powered = this.powered;
    if (powered && !this.wasPowered) {
      this.readMode();
      this.busyUntil = this.sim.now + POWER_ON_BUSY;
      this.applyUart();
      this.uartTx.idle();
    } else if (!powered) {
      this.txd.release();
      this.pending = [];
      this.queue = [];
    }
    this.wasPowered = powered;
    this.refreshAux();
  }

  private readMode(): void {
    const high = (pin: Pin) => pin.isHigh(LOGIC_HIGH, false);
    this.mode = ((high(this.m1) ? 2 : 0) | (high(this.m0) ? 1 : 0)) as E32Mode;
  }

  private onModePins(): void {
    if (!this.uartTx || !this.powered) return;
    const before = this.mode;
    this.readMode();
    if (this.mode === before) return;
    this.pending = [];
    this.config = [];
    this.busyUntil = this.sim.now + MODE_SWITCH_BUSY;
    this.applyUart();
    this.refreshAux();
  }

  private applyUart(): void {
    this.uartRx.baud = this.uartBaud;
    this.uartTx.baud = this.uartBaud;
  }

  // --- AUX ---

  private setAux(): void {
    if (this.powered) this.aux.drive(this.auxHigh ? LOGIC_HIGH : 0, TX_RESISTANCE);
    else this.aux.release();
  }

  /** Drives AUX now and re-checks when the time-based busy conditions end. */
  private refreshAux(): void {
    this.setAux();
    this.sim.cancel(this.auxTimer);
    this.auxTimer = null;
    const end = Math.max(this.busyUntil, this.uartBusyUntil);
    if (this.powered && end > this.sim.now) this.auxTimer = this.sim.scheduleAt(end, () => this.refreshAux());
  }

  // --- UART input ---

  private onUartByte(byte: number): void {
    if (!this.powered) return;
    if (this.mode === 3) {
      this.onConfigByte(byte);
      return;
    }
    if (this.mode === 2) return;
    this.pending.push(byte);
    this.setAux();
    if (this.pending.length >= this.packetCapacity) this.flush();
    else this.armGapTimer();
  }

  private get packetCapacity(): number {
    return this.fixedTransmission ? SUBPACKET_BYTES + 3 : SUBPACKET_BYTES;
  }

  private armGapTimer(): void {
    this.sim.cancel(this.gapTimer);
    this.gapTimer = this.sim.schedule(Math.max(ms(3), (4 * 10 * NS_PER_S) / this.uartBaud), () => this.flush());
  }

  private flush(): void {
    this.sim.cancel(this.gapTimer);
    this.gapTimer = null;
    if (!this.pending.length) return;
    const bytes = this.pending;
    this.pending = [];
    if (this.fixedTransmission && bytes.length <= 3) {
      this.refreshAux();
      return;
    }
    this.queue.push(bytes);
    this.pump();
  }

  private pump(): void {
    if (this.airBusy || !this.queue.length) {
      this.refreshAux();
      return;
    }
    const raw = this.queue.shift()!;
    const fixed = this.fixedTransmission;
    const packet: E32Packet = {
      kind: 'e32',
      senderAddress: this.address,
      target: fixed ? (raw[0] << 8) | raw[1] : null,
      data: fixed ? raw.slice(3) : raw,
      wakeUp: this.mode === 1,
    };
    const channel = fixed ? raw[2] & 0x1f : this.channel;
    const wakeDelay = this.mode === 1 ? ms(WAKE_UP_MS[(this.params[4] >> 3) & 7]) : 0;
    const airtime = ((packet.data.length + OVERHEAD_BYTES) * 8 * NS_PER_S) / this.airRate + wakeDelay;
    this.airBusy = true;
    this.sentPackets++;
    this.setAux();
    const frame: RadioFrame = { freqMHz: 410 + channel, dataRateBps: this.airRate, txPowerDbm: TX_POWER_DBM[this.params[4] & 3], payload: packet };
    this.sim.radio.transmit(this, frame, airtime, () => {
      this.airBusy = false;
      this.pump();
    });
  }

  // --- configuration mode ---

  private onConfigByte(byte: number): void {
    this.config.push(byte);
    this.sim.cancel(this.gapTimer);
    this.gapTimer = this.sim.schedule(CONFIG_GAP, () => (this.config = []));
    const c = this.config;
    if (c.length === 3 && c[0] === c[1] && c[1] === c[2] && [0xc1, 0xc3, 0xc4].includes(c[0])) {
      this.config = [];
      if (c[0] === 0xc1) this.reply([0xc0, ...this.params]);
      else if (c[0] === 0xc3) this.reply(VERSION_REPLY);
      else this.resetModule();
    } else if (c.length === 6 && (c[0] === 0xc0 || c[0] === 0xc2)) {
      this.params.splice(0, 5, ...c.slice(1));
      this.config = [];
      this.busyUntil = this.sim.now + ms(5);
      this.refreshAux();
    } else if (c.length >= 6) {
      this.config = [];
    }
  }

  private reply(bytes: number[]): void {
    this.sendToUart(bytes);
  }

  private sendToUart(bytes: number[]): void {
    for (const b of bytes) this.uartBusyUntil = this.uartTx.send(b);
    this.refreshAux();
  }

  private resetModule(): void {
    this.busyUntil = this.sim.now + POWER_ON_BUSY;
    this.refreshAux();
  }
}
