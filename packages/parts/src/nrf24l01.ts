import {
  CARRIER_DETECT_DBM,
  Part,
  PartInputAction,
  PartState,
  RadioFrame,
  RadioNode,
  ScheduledEvent,
  SpiTarget,
  NS_PER_S,
  ms,
  t,
  us,
} from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

const REG = {
  CONFIG: 0x00,
  EN_AA: 0x01,
  EN_RXADDR: 0x02,
  SETUP_AW: 0x03,
  SETUP_RETR: 0x04,
  RF_CH: 0x05,
  RF_SETUP: 0x06,
  STATUS: 0x07,
  OBSERVE_TX: 0x08,
  RPD: 0x09,
  RX_ADDR_P0: 0x0a,
  RX_ADDR_P1: 0x0b,
  TX_ADDR: 0x10,
  RX_PW_P0: 0x11,
  FIFO_STATUS: 0x17,
  DYNPD: 0x1c,
  FEATURE: 0x1d,
};

const CONFIG_MASK_RX_DR = 0x40;
const CONFIG_MASK_TX_DS = 0x20;
const CONFIG_MASK_MAX_RT = 0x10;
const CONFIG_EN_CRC = 0x08;
const CONFIG_CRCO = 0x04;
const CONFIG_PWR_UP = 0x02;
const CONFIG_PRIM_RX = 0x01;
const STATUS_RX_DR = 0x40;
const STATUS_TX_DS = 0x20;
const STATUS_MAX_RT = 0x10;
const FEATURE_EN_DPL = 0x04;
const FEATURE_EN_ACK_PAY = 0x02;
const FEATURE_EN_DYN_ACK = 0x01;

const CMD_R_RX_PAYLOAD = 0x61;
const CMD_R_RX_PL_WID = 0x60;
const CMD_W_TX_PAYLOAD = 0xa0;
const CMD_W_TX_PAYLOAD_NOACK = 0xb0;
const CMD_W_ACK_PAYLOAD = 0xa8;
const CMD_FLUSH_TX = 0xe1;
const CMD_FLUSH_RX = 0xe2;
const CMD_REUSE_TX_PL = 0xe3;

/** Writable bits per single-byte register. */
const WRITE_MASK: Record<number, number> = {
  0x00: 0x7f,
  0x01: 0x3f,
  0x02: 0x3f,
  0x03: 0x03,
  0x04: 0xff,
  0x05: 0x7f,
  0x06: 0x2f,
  0x0c: 0xff,
  0x0d: 0xff,
  0x0e: 0xff,
  0x0f: 0xff,
  0x11: 0x3f,
  0x12: 0x3f,
  0x13: 0x3f,
  0x14: 0x3f,
  0x15: 0x3f,
  0x16: 0x3f,
  0x1c: 0x3f,
  0x1d: 0x07,
};

const FIFO_DEPTH = 3;
const MAX_PAYLOAD = 32;
const PLL_SETTLE = us(130);
const OSC_STARTUP = ms(1.5);
const ARD_STEP = us(250);
const LOGIC_HIGH_REF = 3.3;
const MIN_SUPPLY = 1.9;
const MAX_SUPPLY = 3.6;
const IRQ_RESISTANCE = 100;
const TX_POWER_DBM = [-18, -12, -6, 0];
/** Datasheet receiver sensitivity at 0.1 % BER. */
const SENSITIVITY_DBM: Record<number, number> = { 250_000: -94, 1_000_000: -85, 2_000_000: -82 };

const ADDRESS_REGS = [REG.RX_ADDR_P0, REG.RX_ADDR_P1, REG.TX_ADDR];

interface FifoEntry {
  data: number[];
  noAck: boolean;
  /** Set for ACK payloads (W_ACK_PAYLOAD): the pipe whose ACK carries them. */
  ackPipe: number | null;
  pid?: number;
}

interface Nrf24Packet {
  kind: 'nrf24';
  /** Address bytes, least significant first (register order). */
  address: number[];
  payload: number[];
  pid: number;
  noAck: boolean;
  isAck: boolean;
  crcBytes: number;
}

const isNrf24Packet = (p: unknown): p is Nrf24Packet => typeof p === 'object' && p !== null && (p as Nrf24Packet).kind === 'nrf24';
const sameBytes = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

type Mode = 'off' | 'standby' | 'rx' | 'tx';

/**
 * nRF24L01(+) 2.4 GHz transceiver on SPI with the register map, FIFOs and Enhanced ShockBurst protocol (auto-ack, ACK
 * payloads, retransmission). Frames travel through `sim.radio`. Not modelled: CE pulses shorter than 10 us (any CE
 * rise starts a transmission), adjacent-channel interference, the ACK payload being retained for duplicate packets,
 * register write restrictions in RX/TX mode and the PLL lock test bits.
 */
export class Nrf24l01 extends Part implements SpiTarget, RadioNode {
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('VCC');
  readonly ce = this.addPin('CE');
  readonly cs = this.addPin('CSN');
  readonly sck = this.addPin('SCK');
  readonly mosi = this.addPin('MOSI');
  readonly miso = this.addPin('MISO');
  readonly irq = this.addPin('IRQ');

  extraDistanceM: number;

  private readonly regs = new Uint8Array(0x20);
  private readonly addr5: Record<number, number[]> = {};
  private status = 0;
  private plosCount = 0;
  private arcCount = 0;
  private txFifo: FifoEntry[] = [];
  private rxFifo: { pipe: number; data: number[] }[] = [];
  private reuse = false;
  private lastTx: FifoEntry | null = null;
  private lastRx: { pid: number; pipe: number; data: number[] } | null = null;
  private pidCounter = 0;

  private mode: Mode = 'off';
  private oscReady = false;
  private oscTimer: ScheduledEvent | null = null;
  private txTimer: ScheduledEvent | null = null;
  private cycleActive = false;
  private currentEntry: FifoEntry | null = null;
  private ackWait = false;
  private ackBusy = false;
  private rxReadyAt = 0;
  /** Bumped on power-down so callbacks of the previous power cycle are ignored. */
  private epoch = 0;
  private wasPowered = false;

  private cmd = -1;
  private pos = 0;
  private writeBuf: number[] = [];

  constructor(id: string, extraDistance = 0) {
    super(id, 'nrf24l01');
    watchSupply(this, this.vcc, this.gnd, { name: 'nRF24L01', max: Infinity, current: 0.012 });
    this.extraDistanceM = extraDistance;
    this.resetRegisters();
    this.ce.onChange(() => this.update());
    this.vcc.onChange(() => this.onSupplyChange());
    this.gnd.onChange(() => this.onSupplyChange());
  }

  protected onAttach(): void {
    this.sim.radio.register(this);
    this.sim.schedule(0, () => {
      this.onSupplyChange();
      this.updateIrq();
    });
  }

  // --- supply ---

  private get supply(): number {
    const v = this.vcc.voltage - (this.gnd.voltage || 0);
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && (this.gnd.voltage || 0) < 0.8 ? v : 0;
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  private onSupplyChange(): void {
    if (!this.powered) {
      if (this.wasPowered) {
        this.wasPowered = false;
        this.resetRegisters();
        this.powerDown();
      }
      this.updateIrq();
      return;
    }
    this.wasPowered = true;
    if (this.supply > MAX_SUPPLY) this.warnOvervoltage();
    this.update();
    this.updateIrq();
  }

  private warnOvervoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:overvoltage`,
      t(
        `${this.id}: nRF24L01 modülünün VCC pini ${this.supply.toFixed(1)} V görüyor; modül 3,3 V ile çalışır (en çok 3,6 V). Gerçek modül zarar görür.`,
        `${this.id}: nRF24L01 module VCC pin sees ${this.supply.toFixed(1)} V; the module runs at 3.3 V (max 3.6 V). A real module will be damaged.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          "VCC pinini kartın 3.3V pinine bağla, 5V'a değil. CE, CSN, SCK ve MOSI sinyal pinleri 5 V mantığa dayanır, ama besleme dayanmaz. " +
            'Uno/Nano 3.3V pini az akım verir; yoğun gönderimde modülün yanına 10 µF kondansatör koymak gerekir.',
          'Connect VCC to the board\'s 3.3V pin, not 5V. CE, CSN, SCK, and MOSI signal pins are 5 V tolerant, but the supply pin is not. ' +
            'The Uno/Nano 3.3V pin provides limited current; place a 10 µF capacitor next to the module for heavy transmission.',
        ),
      },
    );
  }

  // --- RadioNode ---

  get rxSensitivityDbm(): number {
    return SENSITIVITY_DBM[this.dataRateBps];
  }

  canReceive(frame: RadioFrame): boolean {
    const p = frame.payload;
    if (!isNrf24Packet(p) || !this.powered) return false;
    if (frame.freqMHz !== this.freqMHz || frame.dataRateBps !== this.dataRateBps) return false;
    if (p.isAck) return this.ackWait;
    return this.mode === 'rx' && !this.ackBusy && this.sim.now >= this.rxReadyAt;
  }

  receive(frame: RadioFrame): void {
    const p = frame.payload as Nrf24Packet;
    if (p.isAck) {
      if (this.ackWait) this.onAck(p);
    } else if (this.mode === 'rx') {
      this.onData(p);
    }
  }

  // --- derived settings ---

  private get freqMHz(): number {
    return 2400 + this.regs[REG.RF_CH];
  }

  private get dataRateBps(): number {
    const setup = this.regs[REG.RF_SETUP];
    return setup & 0x20 ? 250_000 : setup & 0x08 ? 2_000_000 : 1_000_000;
  }

  private get txPowerDbm(): number {
    return TX_POWER_DBM[(this.regs[REG.RF_SETUP] >> 1) & 3];
  }

  private get addrWidth(): number {
    return ((this.regs[REG.SETUP_AW] & 3) || 3) + 2;
  }

  private get crcBytes(): number {
    if (!(this.regs[REG.CONFIG] & CONFIG_EN_CRC) && !this.regs[REG.EN_AA]) return 0;
    return this.regs[REG.CONFIG] & CONFIG_CRCO ? 2 : 1;
  }

  private get ceHigh(): boolean {
    return this.ce.isHigh(LOGIC_HIGH_REF, false);
  }

  private isDynamic(pipe: number): boolean {
    return (this.regs[REG.FEATURE] & FEATURE_EN_DPL) !== 0 && ((this.regs[REG.DYNPD] >> pipe) & 1) === 1;
  }

  private pipeAddress(pipe: number): number[] {
    if (pipe <= 1) return this.addr5[REG.RX_ADDR_P0 + pipe].slice(0, this.addrWidth);
    const address = this.addr5[REG.RX_ADDR_P1].slice(0, this.addrWidth);
    address[0] = this.regs[REG.RX_ADDR_P0 + pipe];
    return address;
  }

  private matchPipe(address: number[]): number {
    for (let pipe = 0; pipe < 6; pipe++) {
      if ((this.regs[REG.EN_RXADDR] >> pipe) & 1 && sameBytes(this.pipeAddress(pipe), address)) return pipe;
    }
    return -1;
  }

  private airtimeNs(payloadBytes: number): number {
    // preamble 8 + address + packet control field 9 + payload + CRC
    const bits = 8 + 8 * this.addrWidth + 9 + 8 * payloadBytes + 8 * this.crcBytes;
    return Math.round((bits * NS_PER_S) / this.dataRateBps);
  }

  private resetRegisters(): void {
    this.regs.fill(0);
    this.regs[REG.CONFIG] = 0x08;
    this.regs[REG.EN_AA] = 0x3f;
    this.regs[REG.EN_RXADDR] = 0x03;
    this.regs[REG.SETUP_AW] = 0x03;
    this.regs[REG.SETUP_RETR] = 0x03;
    this.regs[REG.RF_CH] = 0x02;
    this.regs[REG.RF_SETUP] = 0x0e;
    this.addr5[REG.RX_ADDR_P0] = [0xe7, 0xe7, 0xe7, 0xe7, 0xe7];
    this.addr5[REG.RX_ADDR_P1] = [0xc2, 0xc2, 0xc2, 0xc2, 0xc2];
    this.addr5[REG.TX_ADDR] = [0xe7, 0xe7, 0xe7, 0xe7, 0xe7];
    [0xc3, 0xc4, 0xc5, 0xc6].forEach((v, i) => (this.regs[0x0c + i] = v));
    this.status = 0;
    this.plosCount = 0;
    this.arcCount = 0;
    this.txFifo = [];
    this.rxFifo = [];
    this.reuse = false;
    this.lastRx = null;
  }

  // --- SPI ---

  spiSelect(): void {
    this.cmd = -1;
    this.pos = 0;
    this.writeBuf = [];
    if (!this.powered) warnUnpowered(this, t('nRF24L01 modülünün', 'nRF24L01 module'), 'VCC', '3.3V');
  }

  spiTransfer(byte: number): number {
    if (!this.powered) return 0;
    if (this.cmd < 0) {
      this.cmd = byte;
      this.runImmediateCommand(byte);
      return this.statusByte();
    }
    return this.dataByte(this.pos++, byte);
  }

  spiDeselect(): void {
    const cmd = this.cmd;
    if (this.powered && cmd >= 0) this.finishCommand(cmd);
    this.cmd = -1;
    this.update();
    this.updateIrq();
  }

  private statusByte(): number {
    const pipe = this.rxFifo.length ? this.rxFifo[0].pipe : 7;
    return this.status | (pipe << 1) | (this.txFifo.length >= FIFO_DEPTH ? 1 : 0);
  }

  private runImmediateCommand(cmd: number): void {
    if (cmd === CMD_FLUSH_TX) {
      this.txFifo = [];
      this.reuse = false;
    } else if (cmd === CMD_FLUSH_RX) {
      this.rxFifo = [];
    } else if (cmd === CMD_REUSE_TX_PL && this.lastTx && !this.nextTxEntry() && this.txFifo.length < FIFO_DEPTH) {
      this.txFifo.push({ ...this.lastTx, pid: undefined });
      this.reuse = true;
    }
  }

  private dataByte(index: number, byte: number): number {
    const cmd = this.cmd;
    if (cmd < 0x20) return this.readRegister(cmd & 0x1f, index);
    if (cmd < 0x40) {
      this.writeRegister(cmd & 0x1f, index, byte);
      return 0;
    }
    if (cmd === CMD_R_RX_PAYLOAD) return this.rxFifo[0]?.data[index] ?? 0;
    if (cmd === CMD_R_RX_PL_WID) return index === 0 ? (this.rxFifo[0]?.data.length ?? 0) : 0;
    if (cmd === CMD_W_TX_PAYLOAD || cmd === CMD_W_TX_PAYLOAD_NOACK || (cmd & 0xf8) === CMD_W_ACK_PAYLOAD) {
      if (this.writeBuf.length < MAX_PAYLOAD) this.writeBuf.push(byte);
    }
    return 0;
  }

  private finishCommand(cmd: number): void {
    if (cmd === CMD_R_RX_PAYLOAD && this.pos > 0) {
      this.rxFifo.shift();
    } else if (this.writeBuf.length && this.txFifo.length < FIFO_DEPTH) {
      const data = this.writeBuf;
      if (cmd === CMD_W_TX_PAYLOAD) {
        this.reuse = false;
        this.txFifo.push({ data, noAck: false, ackPipe: null });
      } else if (cmd === CMD_W_TX_PAYLOAD_NOACK && this.regs[REG.FEATURE] & FEATURE_EN_DYN_ACK) {
        this.reuse = false;
        this.txFifo.push({ data, noAck: true, ackPipe: null });
      } else if ((cmd & 0xf8) === CMD_W_ACK_PAYLOAD && this.regs[REG.FEATURE] & FEATURE_EN_ACK_PAY) {
        this.txFifo.push({ data, noAck: false, ackPipe: cmd & 7 });
      }
    }
  }

  private readRegister(reg: number, index: number): number {
    if (ADDRESS_REGS.includes(reg)) return this.addr5[reg][index] ?? 0;
    if (index > 0) return 0;
    switch (reg) {
      case REG.STATUS:
        return this.statusByte();
      case REG.OBSERVE_TX:
        return (this.plosCount << 4) | this.arcCount;
      case REG.RPD:
        return this.mode === 'rx' && this.sim.radio.carrierDbm(this, this.freqMHz) > CARRIER_DETECT_DBM ? 1 : 0;
      case REG.FIFO_STATUS:
        return (
          (this.reuse ? 0x40 : 0) |
          (this.txFifo.length >= FIFO_DEPTH ? 0x20 : 0) |
          (this.txFifo.length === 0 ? 0x10 : 0) |
          (this.rxFifo.length >= FIFO_DEPTH ? 0x02 : 0) |
          (this.rxFifo.length === 0 ? 0x01 : 0)
        );
      default:
        return this.regs[reg];
    }
  }

  private writeRegister(reg: number, index: number, byte: number): void {
    if (ADDRESS_REGS.includes(reg)) {
      if (index < 5) this.addr5[reg][index] = byte;
      return;
    }
    if (index > 0) return;
    if (reg === REG.STATUS) {
      this.status &= ~(byte & 0x70);
      return;
    }
    const mask = WRITE_MASK[reg];
    if (mask === undefined) return;
    this.regs[reg] = byte & mask;
    if (reg === REG.RF_CH) this.plosCount = 0;
  }

  // --- state machine ---

  private later(delay: number, fn: () => void): ScheduledEvent {
    const epoch = this.epoch;
    return this.sim.schedule(delay, () => {
      if (epoch === this.epoch) fn();
    });
  }

  private nextTxEntry(): FifoEntry | undefined {
    return this.txFifo.find((e) => e.ackPipe === null);
  }

  /** Re-evaluates the operating mode after a change of CE, CONFIG, the TX FIFO or STATUS. */
  private update(): void {
    if (!this.powered || !(this.regs[REG.CONFIG] & CONFIG_PWR_UP)) {
      this.powerDown();
      return;
    }
    if (!this.oscReady) {
      this.oscTimer ??= this.later(OSC_STARTUP, () => {
        this.oscTimer = null;
        this.oscReady = true;
        this.update();
      });
      return;
    }
    if (this.cycleActive || this.ackBusy) return;
    const prx = (this.regs[REG.CONFIG] & CONFIG_PRIM_RX) !== 0;
    if (prx && this.ceHigh) {
      if (this.mode !== 'rx') {
        this.mode = 'rx';
        this.rxReadyAt = this.sim.now + PLL_SETTLE;
      }
      return;
    }
    this.mode = 'standby';
    if (!prx && this.ceHigh && this.nextTxEntry() && !(this.status & STATUS_MAX_RT)) this.startTxCycle();
  }

  private powerDown(): void {
    if (this.mode === 'off' && !this.oscTimer) return;
    this.epoch++;
    this.sim.cancel(this.oscTimer);
    this.sim.cancel(this.txTimer);
    this.oscTimer = null;
    this.txTimer = null;
    this.oscReady = false;
    this.cycleActive = false;
    this.ackWait = false;
    this.ackBusy = false;
    this.mode = 'off';
  }

  private startTxCycle(): void {
    this.cycleActive = true;
    this.mode = 'tx';
    this.arcCount = 0;
    this.txTimer = this.later(PLL_SETTLE, () => this.transmitHead());
  }

  private transmitHead(): void {
    const entry = this.nextTxEntry();
    if (!entry) {
      this.finishCycle();
      return;
    }
    this.currentEntry = entry;
    if (entry.pid === undefined) {
      this.pidCounter = (this.pidCounter + 1) & 3;
      entry.pid = this.pidCounter;
    }
    const packet: Nrf24Packet = {
      kind: 'nrf24',
      address: this.addr5[REG.TX_ADDR].slice(0, this.addrWidth),
      payload: entry.data.slice(),
      pid: entry.pid,
      noAck: entry.noAck,
      isAck: false,
      crcBytes: this.crcBytes,
    };
    const wantAck = !entry.noAck && (this.regs[REG.EN_AA] & 1) !== 0;
    const epoch = this.epoch;
    this.sim.radio.transmit(this, this.frameOf(packet), this.airtimeNs(packet.payload.length), () => {
      if (epoch === this.epoch) this.afterTransmit(entry, wantAck);
    });
  }

  private frameOf(payload: Nrf24Packet): RadioFrame {
    return { freqMHz: this.freqMHz, dataRateBps: this.dataRateBps, txPowerDbm: this.txPowerDbm, payload };
  }

  private afterTransmit(entry: FifoEntry, wantAck: boolean): void {
    if (!wantAck) {
      this.txSuccess(entry);
      return;
    }
    this.ackWait = true;
    const window = (((this.regs[REG.SETUP_RETR] >> 4) & 0xf) + 1) * ARD_STEP;
    this.txTimer = this.later(window, () => this.ackTimeout());
  }

  private ackTimeout(): void {
    this.ackWait = false;
    if (this.arcCount < (this.regs[REG.SETUP_RETR] & 0xf)) {
      this.arcCount++;
      this.transmitHead();
      return;
    }
    this.status |= STATUS_MAX_RT;
    this.plosCount = Math.min(15, this.plosCount + 1);
    this.finishCycle();
  }

  private onAck(ack: Nrf24Packet): void {
    if (!sameBytes(ack.address, this.pipeAddress(0)) || ack.crcBytes !== this.crcBytes) return;
    this.sim.cancel(this.txTimer);
    this.ackWait = false;
    if (ack.payload.length && this.regs[REG.FEATURE] & FEATURE_EN_ACK_PAY && this.rxFifo.length < FIFO_DEPTH) {
      this.rxFifo.push({ pipe: 0, data: ack.payload });
      this.status |= STATUS_RX_DR;
    }
    if (this.currentEntry) this.txSuccess(this.currentEntry);
  }

  private txSuccess(entry: FifoEntry): void {
    this.status |= STATUS_TX_DS;
    this.lastTx = entry;
    if (this.reuse) entry.pid = undefined;
    else this.txFifo = this.txFifo.filter((e) => e !== entry);
    this.finishCycle();
  }

  private finishCycle(): void {
    this.cycleActive = false;
    this.ackWait = false;
    this.currentEntry = null;
    this.update();
    this.updateIrq();
  }

  private onData(p: Nrf24Packet): void {
    const pipe = this.matchPipe(p.address);
    if (pipe < 0 || p.crcBytes !== this.crcBytes) return;
    if (!this.isDynamic(pipe) && p.payload.length !== this.regs[REG.RX_PW_P0 + pipe]) return;
    if (this.rxFifo.length >= FIFO_DEPTH) return;
    const duplicate =
      this.lastRx !== null && this.lastRx.pid === p.pid && this.lastRx.pipe === pipe && sameBytes(this.lastRx.data, p.payload);
    if (!duplicate) {
      this.rxFifo.push({ pipe, data: p.payload.slice() });
      this.lastRx = { pid: p.pid, pipe, data: p.payload.slice() };
      this.status |= STATUS_RX_DR;
      this.updateIrq();
    }
    if (!p.noAck && (this.regs[REG.EN_AA] >> pipe) & 1) {
      this.ackBusy = true;
      this.later(PLL_SETTLE, () => this.sendAck(pipe, p, duplicate));
    }
  }

  private sendAck(pipe: number, received: Nrf24Packet, duplicate: boolean): void {
    let payload: number[] = [];
    const index = this.txFifo.findIndex((e) => e.ackPipe === pipe);
    if (!duplicate && index >= 0 && this.regs[REG.FEATURE] & FEATURE_EN_ACK_PAY) {
      payload = this.txFifo.splice(index, 1)[0].data;
    }
    const ack: Nrf24Packet = {
      kind: 'nrf24',
      address: received.address,
      payload,
      pid: received.pid,
      noAck: false,
      isAck: true,
      crcBytes: this.crcBytes,
    };
    const epoch = this.epoch;
    this.sim.radio.transmit(this, this.frameOf(ack), this.airtimeNs(payload.length), () => {
      if (epoch !== this.epoch) return;
      if (payload.length) this.status |= STATUS_TX_DS;
      this.ackBusy = false;
      this.rxReadyAt = this.sim.now + PLL_SETTLE;
      this.update();
      this.updateIrq();
    });
  }

  private updateIrq(): void {
    if (!this.powered) {
      this.irq.release();
      return;
    }
    const config = this.regs[REG.CONFIG];
    const active =
      (this.status & STATUS_RX_DR && !(config & CONFIG_MASK_RX_DR)) ||
      (this.status & STATUS_TX_DS && !(config & CONFIG_MASK_TX_DS)) ||
      (this.status & STATUS_MAX_RT && !(config & CONFIG_MASK_MAX_RT));
    this.irq.drive(active ? 0 : this.supply, IRQ_RESISTANCE);
  }

  // --- UI ---

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'extraDistance' && value !== undefined) {
      this.extraDistanceM = Math.min(2000, Math.max(0, value));
    }
  }

  getState(): PartState {
    const stats = this.sim.radio.getStats(this);
    return {
      powered: this.powered,
      mode: this.mode,
      channel: this.regs[REG.RF_CH],
      dataRateKbps: this.dataRateBps / 1000,
      sent: stats.sent,
      received: stats.received,
      lost: stats.lost,
      collided: stats.collided,
      lastRssiDbm: stats.lastRssiDbm,
      extraDistance: this.extraDistanceM,
      plosCount: this.plosCount,
      arcCount: this.arcCount,
      irqActive: this.irq.voltage < 0.5,
    };
  }
}
