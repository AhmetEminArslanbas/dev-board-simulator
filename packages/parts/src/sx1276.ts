import { Part, PartInputAction, PartState, RadioFrame, RadioNode, SpiTarget, ms, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

const REG = {
  FIFO: 0x00,
  OP_MODE: 0x01,
  FRF_MSB: 0x06,
  FRF_MID: 0x07,
  FRF_LSB: 0x08,
  PA_CONFIG: 0x09,
  FIFO_ADDR_PTR: 0x0d,
  FIFO_TX_BASE: 0x0e,
  FIFO_RX_BASE: 0x0f,
  FIFO_RX_CURRENT: 0x10,
  IRQ_MASK: 0x11,
  IRQ_FLAGS: 0x12,
  RX_NB_BYTES: 0x13,
  PKT_SNR: 0x19,
  PKT_RSSI: 0x1a,
  RSSI: 0x1b,
  MODEM_CONFIG1: 0x1d,
  MODEM_CONFIG2: 0x1e,
  SYMB_TIMEOUT_LSB: 0x1f,
  PREAMBLE_MSB: 0x20,
  PREAMBLE_LSB: 0x21,
  PAYLOAD_LENGTH: 0x22,
  MODEM_CONFIG3: 0x26,
  SYNC_WORD: 0x39,
  DIO_MAPPING1: 0x40,
  VERSION: 0x42,
  PA_DAC: 0x4d,
};

const IRQ = {
  RX_TIMEOUT: 0x80,
  RX_DONE: 0x40,
  PAYLOAD_CRC_ERROR: 0x20,
  VALID_HEADER: 0x10,
  TX_DONE: 0x08,
};

const LONG_RANGE_MODE = 0x80;
const MODE = { SLEEP: 0, STDBY: 1, TX: 3, RX_CONT: 5, RX_SINGLE: 6 };
const CHIP_VERSION = 0x12;

/** Reset values of the registers a LoRa driver touches (SX1276 datasheet table 41); the rest read 0. */
const RESET_VALUES: Record<number, number> = {
  0x01: 0x09,
  0x06: 0x6c,
  0x07: 0x80,
  0x09: 0x4f,
  0x0a: 0x09,
  0x0b: 0x2b,
  0x0c: 0x20,
  0x0e: 0x80,
  0x1d: 0x72,
  0x1e: 0x70,
  0x1f: 0x64,
  0x21: 0x08,
  0x22: 0x01,
  0x23: 0xff,
  0x31: 0x03,
  0x33: 0x27,
  0x37: 0x0a,
  0x39: 0x12,
  0x42: CHIP_VERSION,
  0x4d: 0x84,
};

const BANDWIDTH_HZ = [7_800, 10_400, 15_600, 20_800, 31_250, 41_700, 62_500, 125_000, 250_000, 500_000];
/** Datasheet sensitivity at 125 kHz (dBm) per spreading factor; other bandwidths shift by 10 * log10(BW / 125 kHz). */
const SENSITIVITY_125K_DBM: Record<number, number> = { 6: -118, 7: -123, 8: -126, 9: -129, 10: -132, 11: -134.5, 12: -137 };
const NOISE_FIGURE_DB = 6;
const FREQ_STEP_MHZ = 32 / 2 ** 19;
const MIN_SUPPLY = 1.8;
const MAX_SUPPLY = 3.7;
const LOGIC_REF = 3.3;
const PIN_RESISTANCE = 100;
const RESET_RECOVERY = ms(5);
const PLL_LOCK = us(100);
/** The LF port (below 525 MHz) and HF port differ in the RSSI offset of the register value. */
const RSSI_OFFSET_LF = 164;
const RSSI_OFFSET_HF = 157;

export interface LoraAirtimeParams {
  sf: number;
  bwHz: number;
  /** Coding rate 1..4 (4/5 .. 4/8). */
  cr: number;
  preamble: number;
  payloadBytes: number;
  crc: boolean;
  implicitHeader: boolean;
  lowDataRateOptimize: boolean;
}

/** Time on air in ns, Semtech AN1200.13 (LoRa modem designer's guide). */
export function loraAirtimeNs(p: LoraAirtimeParams): number {
  const symbolS = 2 ** p.sf / p.bwHz;
  const preambleSymbols = p.preamble + 4.25 + (p.sf === 6 ? 2 : 0);
  const de = p.lowDataRateOptimize ? 1 : 0;
  const numerator = 8 * p.payloadBytes - 4 * p.sf + 28 + (p.crc ? 16 : 0) - (p.implicitHeader ? 20 : 0);
  const payloadSymbols = 8 + Math.max(Math.ceil(numerator / (4 * (p.sf - 2 * de))) * (p.cr + 4), 0);
  return Math.round((preambleSymbols + payloadSymbols) * symbolS * 1e9);
}

export function loraSensitivityDbm(sf: number, bwHz: number): number {
  return (SENSITIVITY_125K_DBM[sf] ?? SENSITIVITY_125K_DBM[7]) + 10 * Math.log10(bwHz / 125_000);
}

interface LoraPacket {
  kind: 'lora';
  sf: number;
  bwHz: number;
  cr: number;
  syncWord: number;
  implicitHeader: boolean;
  crc: boolean;
  data: number[];
  airtimeNs: number;
}

const isLoraPacket = (p: unknown): p is LoraPacket => typeof p === 'object' && p !== null && (p as LoraPacket).kind === 'lora';

/**
 * SX1276 / RA-02 LoRa transceiver on SPI, LoRa mode only (FSK/OOK register set is not modelled, CAD and frequency
 * hopping neither). A receiver hears a packet when frequency (within BW/4), SF, BW and sync word match, it is in
 * RXCONT or inside an open RXSINGLE window and the signal is above the SF/BW sensitivity; explicit-header packets
 * need no CR match, implicit-header ones need the same CR and payload length. Payload bits are never corrupted, so
 * PayloadCrcError is not raised. Path loss below 2 GHz is open terrain with exponent 2.4 (see `pathLossDb`); the
 * 433/868 MHz difference only comes from the carrier frequency.
 */
export class Sx1276 extends Part implements SpiTarget, RadioNode {
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('3.3V');
  readonly rst = this.addPin('RST');
  readonly cs = this.addPin('NSS');
  readonly sck = this.addPin('SCK');
  readonly mosi = this.addPin('MOSI');
  readonly miso = this.addPin('MISO');
  readonly dio0 = this.addPin('DIO0');
  readonly dio1 = this.addPin('DIO1');

  extraDistanceM: number;

  private readonly regs = new Uint8Array(0x80);
  private readonly fifo = new Uint8Array(256);
  private wasPowered = false;
  private inReset = false;
  private readyAt = 0;
  private epoch = 0;
  private locked: LoraPacket | null = null;
  private transmitting = false;

  private writing = false;
  private address = -1;

  constructor(id: string, extraDistance = 0) {
    super(id, 'sx1276');
    watchSupply(this, this.vcc, this.gnd, { name: 'SX1276', max: Infinity, current: 0.011 });
    this.extraDistanceM = extraDistance;
    this.resetRegisters();
    this.vcc.onChange(() => this.onSupplyChange());
    this.gnd.onChange(() => this.onSupplyChange());
    this.rst.onChange(() => this.onResetPin());
  }

  protected onAttach(): void {
    this.sim.radio.register(this);
    this.sim.schedule(0, () => {
      this.onSupplyChange();
      this.updateDio();
    });
  }

  // --- supply / reset ---

  private get supply(): number {
    const v = this.vcc.voltage - (this.gnd.voltage || 0);
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && (this.gnd.voltage || 0) < 0.8 ? v : 0;
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  private get ready(): boolean {
    return this.powered && !this.inReset && this.sim.now >= this.readyAt;
  }

  private onSupplyChange(): void {
    if (!this.powered) {
      if (this.wasPowered) {
        this.wasPowered = false;
        this.resetRegisters();
      }
      this.updateDio();
      return;
    }
    this.wasPowered = true;
    if (this.supply > MAX_SUPPLY) this.warnOvervoltage();
    this.updateDio();
  }

  private onResetPin(): void {
    const low = !this.rst.isHigh(LOGIC_REF, true);
    if (low && !this.inReset) {
      this.inReset = true;
      this.resetRegisters();
      this.updateDio();
    } else if (!low && this.inReset) {
      this.inReset = false;
      this.readyAt = this.sim.now + RESET_RECOVERY;
      this.updateDio();
    }
  }

  private warnOvervoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:overvoltage`,
      t(
        `${this.id}: SX1276 modülünün besleme pini ${this.supply.toFixed(1)} V görüyor; çip 3,3 V ile çalışır (en çok 3,7 V). Gerçek modül zarar görür.`,
        `${this.id}: SX1276 module supply pin sees ${this.supply.toFixed(1)} V; the chip runs at 3.3 V (max 3.7 V). A real module will be damaged.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          "3.3V pinini kartın 3.3V pinine bağla, 5V'a değil. SPI pinleri de (NSS, SCK, MOSI) 3,3 V mantıktır: 5 V'luk Uno/Nano ile " +
            'araya seviye çevirici ya da 1 kΩ + 2 kΩ gerilim bölücü koy. 20 dBm gönderimde besleme 120 mA çeker; modülün yanına 100 µF kondansatör ekle.',
          'Connect 3.3V to the board\'s 3.3V pin, not 5V. The SPI pins (NSS, SCK, MOSI) are also 3.3 V logic: with a 5 V Uno/Nano, ' +
            'use a level shifter or a 1 kΩ + 2 kΩ voltage divider. At 20 dBm TX the supply draws 120 mA; add a 100 µF capacitor next to the module.',
        ),
      },
    );
  }

  private warnLogicVoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:logic-voltage`,
      t(
        `${this.id}: NSS pini ${this.cs.voltage.toFixed(1)} V görüyor; SX1276 mantık girişleri 3,3 V içindir (en çok 3,9 V).`,
        `${this.id}: NSS pin sees ${this.cs.voltage.toFixed(1)} V; SX1276 logic inputs are 3.3 V (max 3.9 V).`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          '5 V kartta NSS, SCK ve MOSI hatlarına 1 kΩ + 2 kΩ gerilim bölücü ya da seviye çevirici koy. MISO çıkışı 3,3 V olduğu için 5 V kart tarafından doğru okunur.',
          'On a 5 V board, place a 1 kΩ + 2 kΩ voltage divider or level shifter on NSS, SCK, and MOSI. MISO outputs 3.3 V, which a 5 V board reads reliably.',
        ),
      },
    );
  }

  // --- configuration ---

  private resetRegisters(): void {
    this.regs.fill(0);
    for (const [reg, value] of Object.entries(RESET_VALUES)) this.regs[Number(reg)] = value;
    this.fifo.fill(0);
    this.abortRadio();
  }

  private get loraMode(): boolean {
    return (this.regs[REG.OP_MODE] & LONG_RANGE_MODE) !== 0;
  }

  private get mode(): number {
    return this.regs[REG.OP_MODE] & 7;
  }

  private get freqMHz(): number {
    const frf = (this.regs[REG.FRF_MSB] << 16) | (this.regs[REG.FRF_MSB + 1] << 8) | this.regs[REG.FRF_LSB];
    return frf * FREQ_STEP_MHZ;
  }

  private get sf(): number {
    return Math.min(12, Math.max(6, this.regs[REG.MODEM_CONFIG2] >> 4));
  }

  private get bwHz(): number {
    return BANDWIDTH_HZ[Math.min(9, this.regs[REG.MODEM_CONFIG1] >> 4)];
  }

  private get cr(): number {
    return Math.min(4, Math.max(1, (this.regs[REG.MODEM_CONFIG1] >> 1) & 7));
  }

  private get implicitHeader(): boolean {
    return (this.regs[REG.MODEM_CONFIG1] & 1) !== 0;
  }

  private get crcOn(): boolean {
    return (this.regs[REG.MODEM_CONFIG2] & 0x04) !== 0;
  }

  private get symbolNs(): number {
    return (2 ** this.sf / this.bwHz) * 1e9;
  }

  private get txPowerDbm(): number {
    const config = this.regs[REG.PA_CONFIG];
    const out = config & 0x0f;
    if (config & 0x80) return (this.regs[REG.PA_DAC] & 7) === 7 && out === 15 ? 20 : 2 + out;
    return 10.8 + 0.6 * ((config >> 4) & 7) - (15 - out);
  }

  private airtimeNs(payloadBytes: number): number {
    return loraAirtimeNs({
      sf: this.sf,
      bwHz: this.bwHz,
      cr: this.cr,
      preamble: (this.regs[REG.PREAMBLE_MSB] << 8) | this.regs[REG.PREAMBLE_LSB],
      payloadBytes,
      crc: this.crcOn,
      implicitHeader: this.implicitHeader,
      lowDataRateOptimize: (this.regs[REG.MODEM_CONFIG3] & 0x08) !== 0,
    });
  }

  // --- RadioNode ---

  get rxSensitivityDbm(): number {
    return loraSensitivityDbm(this.sf, this.bwHz);
  }

  private get listening(): boolean {
    return this.ready && this.loraMode && !this.transmitting && (this.mode === MODE.RX_CONT || this.mode === MODE.RX_SINGLE);
  }

  canReceive(frame: RadioFrame): boolean {
    const p = frame.payload;
    if (!isLoraPacket(p) || !this.powered) return false;
    if (this.locked === p) return true;
    if (!this.listening || p.sf !== this.sf || p.bwHz !== this.bwHz || p.syncWord !== this.regs[REG.SYNC_WORD]) return false;
    if (Math.abs(frame.freqMHz - this.freqMHz) > p.bwHz / 4 / 1e6) return false;
    return !p.implicitHeader || (this.implicitHeader && p.cr === this.cr);
  }

  onFrameStart(frame: RadioFrame, rssiDbm: number): void {
    const p = frame.payload as LoraPacket;
    if (rssiDbm < this.rxSensitivityDbm) return;
    this.locked = p;
    // A collision or a fade destroys the frame without calling receive(); free the receiver afterwards.
    this.later(p.airtimeNs + us(5), () => {
      if (this.locked !== p) return;
      this.locked = null;
      this.finishRxWithoutPacket();
    });
  }

  receive(frame: RadioFrame, rssiDbm: number): void {
    const p = frame.payload as LoraPacket;
    this.locked = null;
    if (p.implicitHeader && this.regs[REG.PAYLOAD_LENGTH] !== p.data.length) {
      this.finishRxWithoutPacket();
      return;
    }
    const base = this.regs[REG.FIFO_RX_BASE];
    p.data.forEach((byte, i) => (this.fifo[(base + i) & 0xff] = byte));
    this.regs[REG.FIFO_RX_CURRENT] = base;
    this.regs[REG.RX_NB_BYTES] = p.data.length;
    const offset = this.freqMHz < 525 ? RSSI_OFFSET_LF : RSSI_OFFSET_HF;
    this.regs[REG.PKT_RSSI] = Math.min(255, Math.max(0, Math.round(rssiDbm + offset)));
    const noiseDbm = -174 + 10 * Math.log10(p.bwHz) + NOISE_FIGURE_DB;
    const snr = Math.min(31, Math.max(-32, rssiDbm - noiseDbm));
    this.regs[REG.PKT_SNR] = Math.round(snr * 4) & 0xff;
    this.setIrq(IRQ.RX_DONE | (p.implicitHeader ? 0 : IRQ.VALID_HEADER));
    if (this.mode === MODE.RX_SINGLE) this.setMode(MODE.STDBY);
  }

  private finishRxWithoutPacket(): void {
    if (this.mode !== MODE.RX_SINGLE) return;
    this.setIrq(IRQ.RX_TIMEOUT);
    this.setMode(MODE.STDBY);
  }

  // --- state machine ---

  private later(delay: number, fn: () => void): void {
    const epoch = this.epoch;
    this.sim.schedule(delay, () => {
      if (epoch === this.epoch) fn();
    });
  }

  /** Drops whatever the radio was doing (timers, a pending TX completion, a locked reception). */
  private abortRadio(): void {
    this.epoch++;
    this.locked = null;
    this.transmitting = false;
  }

  private setMode(mode: number): void {
    this.regs[REG.OP_MODE] = (this.regs[REG.OP_MODE] & ~7) | mode;
    this.abortRadio();
  }

  private writeOpMode(value: number): void {
    const current = this.regs[REG.OP_MODE];
    // LongRangeMode can only be changed in sleep mode.
    const next = this.mode !== MODE.SLEEP ? (value & ~LONG_RANGE_MODE) | (current & LONG_RANGE_MODE) : value;
    if ((next & 7) === MODE.TX && this.transmitting) return;
    this.regs[REG.OP_MODE] = next;
    this.abortRadio();
    if (!this.loraMode || !this.ready) return;
    if (this.mode === MODE.TX) this.startTx();
    else if (this.mode === MODE.RX_SINGLE) this.openRxWindow();
  }

  private startTx(): void {
    const length = this.regs[REG.PAYLOAD_LENGTH];
    const start = this.regs[REG.FIFO_TX_BASE];
    const data = Array.from({ length }, (_, i) => this.fifo[(start + i) & 0xff]);
    const packet: LoraPacket = {
      kind: 'lora',
      sf: this.sf,
      bwHz: this.bwHz,
      cr: this.cr,
      syncWord: this.regs[REG.SYNC_WORD],
      implicitHeader: this.implicitHeader,
      crc: this.crcOn,
      data,
      airtimeNs: this.airtimeNs(length),
    };
    const frame: RadioFrame = { freqMHz: this.freqMHz, dataRateBps: 0, txPowerDbm: this.txPowerDbm, payload: packet };
    this.transmitting = true;
    const epoch = this.epoch;
    this.later(PLL_LOCK, () => {
      this.sim.radio.transmit(this, frame, packet.airtimeNs, () => {
        if (epoch !== this.epoch) return;
        this.transmitting = false;
        this.setIrq(IRQ.TX_DONE);
        this.setMode(MODE.STDBY);
      });
    });
  }

  /** RXSINGLE listens for a preamble for RegSymbTimeout symbols, then gives up with RxTimeout. */
  private openRxWindow(): void {
    const symbols = ((this.regs[REG.MODEM_CONFIG2] & 3) << 8) | this.regs[REG.SYMB_TIMEOUT_LSB];
    this.later(Math.max(1, symbols) * this.symbolNs, () => {
      if (this.locked) return;
      this.setIrq(IRQ.RX_TIMEOUT);
      this.setMode(MODE.STDBY);
    });
  }

  // --- IRQ / DIO ---

  private setIrq(flags: number): void {
    this.regs[REG.IRQ_FLAGS] |= flags;
    this.updateDio();
  }

  private updateDio(): void {
    if (!this.powered || this.inReset) {
      this.dio0.release();
      this.dio1.release();
      return;
    }
    const active = this.regs[REG.IRQ_FLAGS] & ~this.regs[REG.IRQ_MASK];
    const mapping = this.regs[REG.DIO_MAPPING1];
    const dio0 = [IRQ.RX_DONE, IRQ.TX_DONE][(mapping >> 6) & 3] ?? 0;
    const dio1 = (mapping >> 4) & 3 ? 0 : IRQ.RX_TIMEOUT;
    this.dio0.drive(active & dio0 ? this.supply : 0, PIN_RESISTANCE);
    this.dio1.drive(active & dio1 ? this.supply : 0, PIN_RESISTANCE);
  }

  // --- SPI ---

  spiSelect(): void {
    this.address = -1;
    if (!this.powered) warnUnpowered(this, t('SX1276 modülünün', 'SX1276 module'), '3.3V', '3.3V');
  }

  spiTransfer(byte: number): number {
    if (!this.ready) return 0;
    if (this.address < 0) {
      this.writing = (byte & 0x80) !== 0;
      this.address = byte & 0x7f;
      return 0;
    }
    const reg = this.address;
    if (reg !== REG.FIFO) this.address = (reg + 1) & 0x7f;
    if (!this.writing) return this.readRegister(reg);
    this.writeRegister(reg, byte);
    return 0;
  }

  spiDeselect(): void {
    this.address = -1;
    if (this.powered && this.cs.voltage > 3.9) this.warnLogicVoltage();
  }

  private readRegister(reg: number): number {
    switch (reg) {
      case REG.FIFO: {
        const ptr = this.regs[REG.FIFO_ADDR_PTR];
        this.regs[REG.FIFO_ADDR_PTR] = (ptr + 1) & 0xff;
        return this.fifo[ptr];
      }
      case REG.RSSI: {
        const dbm = this.sim.radio.carrierDbm(this, this.freqMHz);
        return this.listening && Number.isFinite(dbm) ? Math.min(255, Math.max(0, Math.round(dbm + (this.freqMHz < 525 ? RSSI_OFFSET_LF : RSSI_OFFSET_HF)))) : 0;
      }
      default:
        return this.regs[reg];
    }
  }

  private writeRegister(reg: number, value: number): void {
    switch (reg) {
      case REG.FIFO: {
        const ptr = this.regs[REG.FIFO_ADDR_PTR];
        this.fifo[ptr] = value;
        this.regs[REG.FIFO_ADDR_PTR] = (ptr + 1) & 0xff;
        return;
      }
      case REG.OP_MODE:
        this.writeOpMode(value);
        return;
      case REG.IRQ_FLAGS:
        this.regs[REG.IRQ_FLAGS] &= ~value;
        this.updateDio();
        return;
      case REG.IRQ_MASK:
      case REG.DIO_MAPPING1:
        this.regs[reg] = value;
        this.updateDio();
        return;
      case REG.VERSION:
      case REG.RX_NB_BYTES:
      case REG.FIFO_RX_CURRENT:
      case REG.PKT_SNR:
      case REG.PKT_RSSI:
      case REG.RSSI:
        return;
      default:
        this.regs[reg] = value;
    }
  }

  // --- UI ---

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'extraDistance' && value !== undefined) {
      this.extraDistanceM = Math.min(300_000, Math.max(0, value));
    }
  }

  getState(): PartState {
    const stats = this.sim.radio.getStats(this);
    const modeNames: Record<number, string> = { 0: 'sleep', 1: 'standby', 3: 'tx', 5: 'rx', 6: 'rx' };
    return {
      powered: this.powered,
      mode: !this.powered ? 'off' : (modeNames[this.mode] ?? 'standby'),
      lora: this.loraMode,
      freqMHz: Math.round(this.freqMHz * 1000) / 1000,
      sf: this.sf,
      bwKHz: this.bwHz / 1000,
      txPowerDbm: this.txPowerDbm,
      sent: stats.sent,
      received: stats.received,
      lost: stats.lost,
      collided: stats.collided,
      lastRssiDbm: stats.lastRssiDbm,
      extraDistance: this.extraDistanceM,
      irqFlags: this.regs[REG.IRQ_FLAGS],
      dio0Active: this.dio0.voltage > 1.5,
    };
  }
}
