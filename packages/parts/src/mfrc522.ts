import { Part, PartInputAction, PartState, ScheduledEvent, SpiTarget, ms, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchLogicInputs, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

/** ISO/IEC 14443-3 type A CRC (CRC_A); the low byte is sent first. */
export function crcA(data: readonly number[]): number {
  let crc = 0x6363;
  for (let byte of data) {
    byte ^= crc & 0xff;
    byte = (byte ^ (byte << 4)) & 0xff;
    crc = ((crc >> 8) ^ (byte << 8) ^ (byte << 3) ^ (byte >> 4)) & 0xffff;
  }
  return crc;
}

const withCrc = (data: number[]): number[] => {
  const crc = crcA(data);
  return [...data, crc & 0xff, crc >> 8];
};

const crcOk = (frame: readonly number[]): boolean => {
  if (frame.length < 3) return false;
  const crc = crcA(frame.slice(0, -2));
  return frame[frame.length - 2] === (crc & 0xff) && frame[frame.length - 1] === crc >> 8;
};

const CMD_REQA = 0x26;
const CMD_WUPA = 0x52;
const CMD_SEL1 = 0x93;
const CMD_HLTA = 0x50;
const CMD_READ = 0x30;
const CMD_WRITE = 0xa0;
const KEY_A = 0x60;
const KEY_B = 0x61;
const ACK = 0x0a;
const NACK_INVALID = 0x04;
const SAK_CLASSIC_1K = 0x08;
const ATQA_CLASSIC_1K = [0x04, 0x00];
const BLOCKS = 64;
const BLOCK_SIZE = 16;
const DEFAULT_KEY = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
const DEFAULT_ACCESS = [0xff, 0x07, 0x80, 0x69];

interface PiccReply {
  data: number[];
  /** Valid bits in the last byte; 0 means all 8 (ACK/NACK are 4-bit frames). */
  bits: number;
}

export const parseUid = (text: string): number[] => {
  const hex = text.replace(/[^0-9a-fA-F]/g, '').padEnd(8, '0').slice(0, 8);
  return [0, 2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2), 16));
};

const formatUid = (uid: readonly number[]): string => uid.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');

/**
 * MIFARE Classic 1K card with a 4-byte UID (no pins). It answers REQA/WUPA, anticollision/select (cascade level 1), HLTA
 * and authenticated READ/WRITE of its 64 blocks when `near` the reader. Not modelled: value blocks, access-condition
 * bits (every authenticated block is readable/writable), Crypto1 itself (frames after authentication are plain).
 */
export class RfidCard extends Part {
  readonly uid: number[];
  near: boolean;
  private readonly memory = new Uint8Array(BLOCKS * BLOCK_SIZE);
  private state: 'idle' | 'ready' | 'active' | 'halt' = 'idle';
  private authSector = -1;
  private pendingWrite = -1;

  constructor(id: string, uid = 'DEADBEEF', near = false) {
    super(id, 'rfid-card');
    this.uid = parseUid(uid);
    this.near = near;
    this.memory.set([...this.uid, this.uid[0] ^ this.uid[1] ^ this.uid[2] ^ this.uid[3], SAK_CLASSIC_1K, ...ATQA_CLASSIC_1K]);
    for (let sector = 0; sector < BLOCKS / 4; sector++) {
      this.memory.set([...DEFAULT_KEY, ...DEFAULT_ACCESS, ...DEFAULT_KEY], (sector * 4 + 3) * BLOCK_SIZE);
    }
  }

  getState(): PartState {
    return { uid: formatUid(this.uid), near: this.near, state: this.state, authSector: this.authSector };
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'near') this.setNear((value ?? 0) > 0);
  }

  setNear(near: boolean): void {
    if (near === this.near) return;
    this.near = near;
    this.powerCycle();
  }

  /** Block contents (16 bytes). */
  block(index: number): number[] {
    return [...this.memory.subarray(index * BLOCK_SIZE, (index + 1) * BLOCK_SIZE)];
  }

  private powerCycle(): void {
    this.state = 'idle';
    this.authSector = -1;
    this.pendingWrite = -1;
  }

  /** Reader stopped Crypto1 (PCD_StopCrypto1). */
  endAuthentication(): void {
    this.authSector = -1;
  }

  /** MFAuthent: `data` is [keyType, block, key x6, uid x4]. */
  authenticate(data: readonly number[]): boolean {
    if (this.state !== 'active' || data.length < 12) return false;
    const [type, block] = data;
    if ((type !== KEY_A && type !== KEY_B) || block >= BLOCKS) return false;
    if (!this.uid.every((b, i) => b === data[8 + i])) return false;
    const trailer = (block - (block % 4) + 3) * BLOCK_SIZE;
    const keyOffset = type === KEY_A ? 0 : 10;
    const stored = this.memory.subarray(trailer + keyOffset, trailer + keyOffset + 6);
    if (!data.slice(2, 8).every((b, i) => b === stored[i])) return false;
    this.authSector = block >> 2;
    return true;
  }

  /** One frame from the reader; null means the card stays silent. `lastBits` is TxLastBits (0 = full bytes). */
  receive(frame: readonly number[], lastBits: number): PiccReply | null {
    if (!this.near) return null;
    if (lastBits === 7 && frame.length === 1) return this.wakeUp(frame[0]);
    if (this.state === 'ready') return this.anticollision(frame);
    if (this.state !== 'active') return null;
    if (this.pendingWrite >= 0) return this.writeData(frame);
    return this.command(frame);
  }

  private wakeUp(command: number): PiccReply | null {
    const awake = this.state === 'idle' || this.state === 'ready';
    const wakes = command === CMD_WUPA ? awake || this.state === 'halt' : command === CMD_REQA && awake;
    if (!wakes) return null;
    this.state = 'ready';
    this.authSector = -1;
    this.pendingWrite = -1;
    return { data: [...ATQA_CLASSIC_1K], bits: 0 };
  }

  private anticollision(frame: readonly number[]): PiccReply | null {
    if (frame[0] !== CMD_SEL1) return null;
    const bcc = this.uid[0] ^ this.uid[1] ^ this.uid[2] ^ this.uid[3];
    if (frame.length === 2 && frame[1] === 0x20) return { data: [...this.uid, bcc], bits: 0 };
    if (frame.length === 9 && frame[1] === 0x70 && crcOk(frame) && this.uid.every((b, i) => b === frame[2 + i]) && frame[6] === bcc) {
      this.state = 'active';
      return { data: withCrc([SAK_CLASSIC_1K]), bits: 0 };
    }
    return null;
  }

  private command(frame: readonly number[]): PiccReply | null {
    if (frame.length !== 4 || !crcOk(frame)) return null;
    const [cmd, block] = frame;
    if (cmd === CMD_HLTA && block === 0x00) {
      this.state = 'halt';
      this.authSector = -1;
      return null;
    }
    if (cmd !== CMD_READ && cmd !== CMD_WRITE) return null;
    if (block >= BLOCKS || this.authSector !== block >> 2) return { data: [NACK_INVALID], bits: 4 };
    if (cmd === CMD_READ) return { data: withCrc(this.readBlock(block)), bits: 0 };
    if (block === 0) return { data: [NACK_INVALID], bits: 4 };
    this.pendingWrite = block;
    return { data: [ACK], bits: 4 };
  }

  private readBlock(block: number): number[] {
    const data = this.block(block);
    // Key A is never readable from a sector trailer.
    if (block % 4 === 3) data.fill(0, 0, 6);
    return data;
  }

  private writeData(frame: readonly number[]): PiccReply {
    const block = this.pendingWrite;
    this.pendingWrite = -1;
    if (frame.length !== BLOCK_SIZE + 2 || !crcOk(frame)) return { data: [NACK_INVALID], bits: 4 };
    this.memory.set(frame.slice(0, BLOCK_SIZE), block * BLOCK_SIZE);
    return { data: [ACK], bits: 4 };
  }
}

const REG = {
  Command: 0x01,
  ComIEn: 0x02,
  DivIEn: 0x03,
  ComIrq: 0x04,
  DivIrq: 0x05,
  Error: 0x06,
  Status1: 0x07,
  Status2: 0x08,
  FifoData: 0x09,
  FifoLevel: 0x0a,
  Control: 0x0c,
  BitFraming: 0x0d,
  Coll: 0x0e,
  TxControl: 0x14,
  CrcResultH: 0x21,
  CrcResultL: 0x22,
  TMode: 0x2a,
  TPrescaler: 0x2b,
  TReloadH: 0x2c,
  TReloadL: 0x2d,
  Version: 0x37,
};

const CMD_IDLE = 0x00;
const CMD_CALC_CRC = 0x03;
const CMD_TRANSCEIVE = 0x0c;
const CMD_MF_AUTHENT = 0x0e;
const CMD_SOFT_RESET = 0x0f;
const IRQ_TIMER = 0x01;
const IRQ_ERR = 0x02;
const IRQ_IDLE = 0x10;
const IRQ_RX = 0x20;
const IRQ_TX = 0x40;
const DIV_IRQ_CRC = 0x04;
const ERR_COLLISION = 0x08;
const CRYPTO_ON = 0x08;
const FIFO_SIZE = 64;
const VERSION_V2 = 0x92;
const RF_BITRATE = 106_000;
const MIN_SUPPLY = 2.5;
const MAX_SUPPLY = 3.6;
const LOGIC_REF = 3.3;
const IRQ_RESISTANCE = 100;

type Mode = 'running' | 'reset';

/**
 * MFRC522 13.56 MHz reader on SPI (SDA = chip select). Register file, 64-byte FIFO and the CalcCRC, Transceive,
 * MFAuthent and SoftReset commands are emulated against `RfidCard` parts that are `near`. Not modelled: I2C/UART
 * interfaces, the self test, hardware CRC/parity switches (TxModeReg/RxModeReg), anticollision with several cards
 * (two cards in range only produce a collision error), receiver gain and field strength.
 */
export class Mfrc522 extends Part implements SpiTarget {
  readonly cs = this.addPin('SDA');
  readonly sck = this.addPin('SCK');
  readonly mosi = this.addPin('MOSI');
  readonly miso = this.addPin('MISO');
  readonly irq = this.addPin('IRQ');
  readonly gnd = this.addPin('GND');
  readonly rst = this.addPin('RST');
  readonly vcc = this.addPin('3.3V');

  private readonly regs = new Uint8Array(64);
  private fifo: number[] = [];
  private mode: Mode = 'running';
  private phase = 0;
  private reading = false;
  private address = 0;
  private pending: ScheduledEvent | null = null;
  private frames = 0;
  private lastRxBits = 0;
  private lastUid: string | null = null;

  constructor(id: string) {
    super(id, 'mfrc522');
    watchSupply(this, this.vcc, this.gnd, { name: 'MFRC522', max: Infinity, current: 0.013 });
    watchLogicInputs(this, [this.cs, this.sck, this.mosi, this.rst], 'MFRC522');
    this.addElement(new ResistanceElement(this.rst, this.vcc, 100_000));
    this.resetRegisters();
    this.rst.onChange(() => this.onResetPin());
    this.vcc.onChange(() => this.checkSupply());
    this.gnd.onChange(() => this.checkSupply());
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.updateIrq());
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t('MFRC522 modülünün', 'MFRC522 module'), '3.3V', '3.3V');
    });
  }

  private get supply(): number {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && g < 0.8 ? v : 0;
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  private get active(): boolean {
    return this.powered && this.mode === 'running';
  }

  getState(): PartState {
    return {
      powered: this.powered,
      antenna: (this.regs[REG.TxControl] & 0x03) === 0x03,
      crypto: (this.regs[REG.Status2] & CRYPTO_ON) !== 0,
      frames: this.frames,
      lastUid: this.lastUid,
      irqActive: this.irqActive,
    };
  }

  private checkSupply(): void {
    if (this.supply > MAX_SUPPLY) {
      this.sim.circuit.warn(
        `${this.id}:overvoltage`,
        t(
          `${this.id}: MFRC522 3.3V pini ${this.supply.toFixed(1)} V görüyor; çip 3,3 V ile çalışır (en çok 3,6 V). Gerçek modül zarar görür.`,
          `${this.id}: MFRC522 3.3V pin sees ${this.supply.toFixed(1)} V; the chip runs at 3.3 V (max 3.6 V). A real module will be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "3.3V pinini kartın 3.3V pinine bağla, 5V'a değil. SDA/SCK/MOSI/RST sinyalleri 5 V mantıkla çalışan kartlarda genelde çalışır ama garanti değildir; uzun süreli kullanımda 1 kΩ/2 kΩ bölücü kullan.",
            'Connect 3.3V to the board\'s 3.3V pin, not 5V. SDA/SCK/MOSI/RST signals often work with 5 V logic boards, but it is not guaranteed; use a 1 kΩ/2 kΩ voltage divider for long-term use.',
          ),
        },
      );
    }
    if (!this.powered) this.cancelPending();
  }

  // --- SPI ---

  spiSelect(): void {
    this.phase = 0;
  }

  spiTransfer(byte: number): number {
    if (!this.active) return 0;
    if (this.phase === 0) {
      this.phase = 1;
      this.reading = (byte & 0x80) !== 0;
      this.address = (byte >> 1) & 0x3f;
      return 0;
    }
    if (this.reading) return this.readRegister(this.address);
    this.writeRegister(this.address, byte);
    return 0;
  }

  spiDeselect(): void {
    this.phase = 0;
  }

  // --- registers ---

  private resetRegisters(): void {
    this.regs.fill(0);
    this.fifo = [];
    this.regs[REG.Command] = 0x20;
    this.regs[REG.ComIEn] = 0x80;
    this.regs[0x11] = 0x3f;
    this.regs[0x14] = 0x80;
    this.regs[0x16] = 0x10;
    this.regs[0x17] = 0x84;
    this.regs[0x18] = 0x84;
    this.regs[0x19] = 0x4d;
    this.regs[0x24] = 0x26;
    this.regs[0x26] = 0x48;
    this.regs[0x27] = 0x88;
    this.regs[0x28] = 0x20;
    this.regs[0x29] = 0x20;
    this.regs[REG.Version] = VERSION_V2;
  }

  private onResetPin(): void {
    const low = !this.rst.isHigh(LOGIC_REF, true);
    if (low && this.mode === 'running') {
      this.mode = 'reset';
      this.cancelPending();
      this.resetRegisters();
      this.updateIrq();
    } else if (!low && this.mode === 'reset') {
      this.mode = 'running';
    }
  }

  private readRegister(address: number): number {
    switch (address) {
      case REG.FifoData:
        return this.fifo.shift() ?? 0;
      case REG.FifoLevel:
        return this.fifo.length;
      case REG.Status1:
        return (this.irqActive ? 0x10 : 0) | 0x20;
      case REG.Control:
        return this.lastRxBits & 0x07;
      case REG.ComIrq:
      case REG.DivIrq:
        return this.regs[address] & 0x7f;
      default:
        return this.regs[address];
    }
  }

  private writeRegister(address: number, value: number): void {
    switch (address) {
      case REG.Command:
        this.regs[REG.Command] = value & 0x3f;
        this.runCommand(value & 0x0f);
        break;
      case REG.ComIrq:
      case REG.DivIrq:
        this.regs[address] = value & 0x80 ? this.regs[address] | (value & 0x7f) : this.regs[address] & ~(value & 0x7f);
        this.updateIrq();
        break;
      case REG.ComIEn:
      case REG.DivIEn:
        this.regs[address] = value;
        this.updateIrq();
        break;
      case REG.FifoData:
        if (this.fifo.length < FIFO_SIZE) this.fifo.push(value);
        else this.regs[REG.Error] |= 0x10;
        break;
      case REG.FifoLevel:
        if (value & 0x80) {
          this.fifo = [];
          this.regs[REG.Error] &= ~0x10;
        }
        break;
      case REG.Status2:
        if (this.regs[REG.Status2] & CRYPTO_ON && !(value & CRYPTO_ON)) this.endCrypto();
        this.regs[REG.Status2] = (value & 0x07) | (this.regs[REG.Status2] & value & CRYPTO_ON);
        break;
      case REG.Error:
      case REG.Version:
        break;
      case REG.BitFraming:
        this.regs[address] = value;
        if (value & 0x80 && (this.regs[REG.Command] & 0x0f) === CMD_TRANSCEIVE) this.startTransceive();
        break;
      default:
        this.regs[address] = value;
    }
  }

  private runCommand(command: number): void {
    if (command === CMD_IDLE) {
      this.cancelPending();
    } else if (command === CMD_SOFT_RESET) {
      this.cancelPending();
      this.resetRegisters();
      this.updateIrq();
    } else if (command === CMD_CALC_CRC) {
      this.calculateCrc();
    } else if (command === CMD_MF_AUTHENT) {
      this.startAuthentication();
    }
  }

  private calculateCrc(): void {
    const crc = crcA(this.fifo);
    this.fifo = [];
    this.regs[REG.CrcResultH] = crc >> 8;
    this.regs[REG.CrcResultL] = crc & 0xff;
    this.regs[REG.DivIrq] |= DIV_IRQ_CRC;
    this.updateIrq();
  }

  // --- interrupts ---

  private get irqActive(): boolean {
    const com = this.regs[REG.ComIrq] & this.regs[REG.ComIEn] & 0x7f;
    const div = this.regs[REG.DivIrq] & this.regs[REG.DivIEn] & 0x7f;
    return (com | div) !== 0;
  }

  private updateIrq(): void {
    const inverted = (this.regs[REG.ComIEn] & 0x80) !== 0;
    const high = this.irqActive !== inverted;
    if (this.powered) this.irq.drive(high ? LOGIC_REF : 0, IRQ_RESISTANCE);
    else this.irq.release();
  }

  private raise(bits: number): void {
    this.regs[REG.ComIrq] |= bits;
    this.updateIrq();
  }

  // --- RF side ---

  private cancelPending(): void {
    this.sim.cancel(this.pending);
    this.pending = null;
  }

  private nearCards(): RfidCard[] {
    if ((this.regs[REG.TxControl] & 0x03) !== 0x03) return [];
    return [...this.sim.parts.values()].filter((p): p is RfidCard => p instanceof RfidCard && p.near);
  }

  private timeoutNs(): number | null {
    if (!(this.regs[REG.TMode] & 0x80)) return null;
    const prescaler = ((this.regs[REG.TMode] & 0x0f) << 8) | this.regs[REG.TPrescaler];
    const reload = (this.regs[REG.TReloadH] << 8) | this.regs[REG.TReloadL] || 0x10000;
    return (reload * (2 * prescaler + 1) * 1e9) / 13_560_000;
  }

  private startTransceive(): void {
    this.cancelPending();
    const frame = this.fifo.splice(0);
    const lastBits = this.regs[REG.BitFraming] & 0x07;
    this.regs[REG.Error] = 0;
    this.frames++;
    const cards = this.nearCards();
    let reply: PiccReply | null = null;
    let collision = false;
    if (cards.length === 1) {
      reply = cards[0].receive(frame, lastBits);
    } else if (cards.length > 1) {
      collision = true;
      this.warnTwoCards();
      reply = cards[0].receive(frame, lastBits);
    }
    const txNs = us(((frame.length * 9) / RF_BITRATE) * 1e6);
    if (!reply) {
      this.scheduleTimeout();
      return;
    }
    const rxNs = us(((reply.data.length * 9) / RF_BITRATE) * 1e6) + us(200);
    this.pending = this.sim.schedule(txNs + rxNs, () => {
      this.pending = null;
      this.fifo = collision ? [0xff] : reply.data.slice();
      this.lastRxBits = reply.bits;
      if (collision) {
        this.regs[REG.Error] |= ERR_COLLISION;
        this.regs[REG.Coll] = 0x20;
      }
      if (reply.data.length === 5) this.lastUid = formatUid(reply.data.slice(0, 4));
      this.regs[REG.Command] = 0;
      this.raise(IRQ_TX | IRQ_RX | IRQ_IDLE | (collision ? IRQ_ERR : 0));
    });
  }

  private scheduleTimeout(): void {
    const timeout = this.timeoutNs();
    if (timeout === null) return;
    this.pending = this.sim.schedule(timeout, () => {
      this.pending = null;
      this.raise(IRQ_TIMER);
    });
  }

  private startAuthentication(): void {
    this.cancelPending();
    const data = this.fifo.splice(0);
    this.frames++;
    const cards = this.nearCards();
    if (cards.length === 1 && cards[0].authenticate(data)) {
      this.pending = this.sim.schedule(ms(1), () => {
        this.pending = null;
        this.regs[REG.Status2] |= CRYPTO_ON;
        this.regs[REG.Command] = 0;
        this.raise(IRQ_IDLE);
      });
      return;
    }
    this.scheduleTimeout();
  }

  private endCrypto(): void {
    for (const card of this.nearCards()) card.endAuthentication();
  }

  private warnTwoCards(): void {
    this.sim.circuit.warn(
      `${this.id}:collision`,
      t(
        `${this.id}: okuyucunun alanında birden fazla kart var; çarpışma oluştu, kart seri numarası okunamaz.`,
        `${this.id}: multiple cards are in the reader's field; collision occurred and the card UID cannot be read.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t('Aynı anda yalnızca bir kartı yakın (near) yap; kartlardan birini uzaklaştır.', 'Keep only one card near the reader at a time; move the other card away.'),
      },
    );
  }
}
