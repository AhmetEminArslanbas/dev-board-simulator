import { us } from '@sim/core';

/** Execution times from the HD44780 datasheet (fosc = 270 kHz). */
const T_CLEAR = us(1520);
const T_COMMAND = us(37);
const T_DATA = us(41);

/** Character LCD controller (HD44780 / compatible) at instruction level, including 4-bit mode and busy time. */
export class Hd44780 {
  readonly ddram = new Uint8Array(0x80).fill(0x20);
  readonly cgram = new Uint8Array(64);
  address = 0;
  inCgram = false;
  increment = true;
  displayShiftOnWrite = false;
  displayOn = false;
  cursorOn = false;
  blinkOn = false;
  fourBit = false;
  twoLines = false;
  shift = 0;
  /** Commands that arrived while the controller was still busy (and were therefore lost). */
  droppedWhileBusy = 0;
  private pendingHigh: number | null = null;
  private busyUntil = 0;

  constructor(
    readonly cols: number,
    readonly rows: number,
  ) {}

  /** Falling edge of E: `data` holds D7..D0 (in 4-bit mode only D7..D4 are wired). Returns false if dropped. */
  latch(rs: boolean, data: number, now: number): boolean {
    if (!this.fourBit) return this.execute(rs, data & 0xff, now);
    const nibble = data & 0xf0;
    if (this.pendingHigh === null) {
      this.pendingHigh = nibble;
      return true;
    }
    const byte = this.pendingHigh | (nibble >> 4);
    this.pendingHigh = null;
    return this.execute(rs, byte, now);
  }

  private execute(rs: boolean, byte: number, now: number): boolean {
    if (now < this.busyUntil) {
      this.droppedWhileBusy++;
      return false;
    }
    this.busyUntil = now + T_COMMAND;
    if (rs) {
      this.writeData(byte);
      this.busyUntil = now + T_DATA;
      return true;
    }
    if (byte & 0x80) {
      this.address = byte & 0x7f;
      this.inCgram = false;
    } else if (byte & 0x40) {
      this.address = byte & 0x3f;
      this.inCgram = true;
    } else if (byte & 0x20) {
      const wasFourBit = this.fourBit;
      this.fourBit = (byte & 0x10) === 0;
      this.twoLines = (byte & 0x08) !== 0;
      if (this.fourBit !== wasFourBit) this.pendingHigh = null;
    } else if (byte & 0x10) {
      const right = (byte & 0x04) !== 0;
      if (byte & 0x08) this.shift += right ? -1 : 1;
      else this.moveAddress(right ? 1 : -1);
    } else if (byte & 0x08) {
      this.displayOn = (byte & 0x04) !== 0;
      this.cursorOn = (byte & 0x02) !== 0;
      this.blinkOn = (byte & 0x01) !== 0;
    } else if (byte & 0x04) {
      this.increment = (byte & 0x02) !== 0;
      this.displayShiftOnWrite = (byte & 0x01) !== 0;
    } else if (byte & 0x02) {
      this.address = 0;
      this.inCgram = false;
      this.shift = 0;
      this.busyUntil = now + T_CLEAR;
    } else if (byte & 0x01) {
      this.ddram.fill(0x20);
      this.address = 0;
      this.inCgram = false;
      this.increment = true;
      this.shift = 0;
      this.busyUntil = now + T_CLEAR;
    }
    return true;
  }

  private writeData(byte: number): void {
    if (this.inCgram) {
      this.cgram[this.address & 0x3f] = byte & 0x1f;
      this.address = (this.address + (this.increment ? 1 : -1)) & 0x3f;
      return;
    }
    this.ddram[this.address] = byte;
    this.moveAddress(this.increment ? 1 : -1);
    if (this.displayShiftOnWrite) this.shift += this.increment ? 1 : -1;
  }

  /** DDRAM addresses: 1 line 0x00-0x4F; 2 lines 0x00-0x27 and 0x40-0x67. */
  private moveAddress(delta: number): void {
    if (!this.twoLines) {
      this.address = (this.address + delta + 0x50) % 0x50;
      return;
    }
    const line = this.address >= 0x40 ? 1 : 0;
    let offset = (this.address & 0x3f) + delta;
    let nextLine = line;
    if (offset > 0x27) {
      offset = 0;
      nextLine = 1 - line;
    } else if (offset < 0) {
      offset = 0x27;
      nextLine = 1 - line;
    }
    this.address = nextLine * 0x40 + offset;
  }

  /** DDRAM address shown at a screen position (20x4 modules map rows 2/3 after rows 0/1). */
  private addressAt(row: number, col: number): number {
    const base = [0x00, 0x40, this.cols, 0x40 + this.cols][row] ?? 0;
    const lineLength = this.twoLines ? 40 : 80;
    const offset = (((base & 0x3f) + col + this.shift) % lineLength + lineLength) % lineLength;
    return (base & 0x40) | offset;
  }

  /** Character codes currently visible, row-major. */
  visibleCharacters(): number[] {
    const out: number[] = [];
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) out.push(this.displayOn ? this.ddram[this.addressAt(r, c)] : 0x20);
    }
    return out;
  }

  /** Cursor position on screen, or null when it is outside the visible window. */
  cursorPosition(): { x: number; y: number } | null {
    if (this.inCgram) return null;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) if (this.addressAt(r, c) === this.address) return { x: c, y: r };
    }
    return null;
  }
}
