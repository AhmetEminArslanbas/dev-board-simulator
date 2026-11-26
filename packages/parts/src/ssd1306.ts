import { I2cTarget, Part, PartState, Pin, t } from '@sim/core';
import { I2C_MODULE_PULLUP, hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

export const SSD1306_WIDTH = 128;
export const SSD1306_HEIGHT = 64;
const PAGES = SSD1306_HEIGHT / 8;
const RAM_SIZE = SSD1306_WIDTH * PAGES;

type AddressingMode = 'horizontal' | 'vertical' | 'page';

/** Number of argument bytes that follow a two-or-more-byte command. */
const COMMAND_ARGS: Record<number, number> = {
  0x20: 1, // memory addressing mode
  0x21: 2, // column address range
  0x22: 2, // page address range
  0x26: 6, // scroll setup (right/left horizontal)
  0x27: 6,
  0x29: 5, // vertical + horizontal scroll setup
  0x2a: 5,
  0x81: 1, // contrast
  0x8d: 1, // charge pump
  0xa3: 2, // vertical scroll area
  0xa8: 1, // multiplex ratio
  0xd3: 1, // display offset
  0xd5: 1, // clock divide / oscillator
  0xd9: 1, // pre-charge period
  0xda: 1, // COM pins configuration
  0xdb: 1, // VCOMH deselect level
};

/** SSD1306 128x64 OLED module on I2C (DATA = SDA, CLK = SCL), default address 0x3C. */
export class Ssd1306 extends Part implements I2cTarget {
  readonly sda: Pin;
  readonly scl: Pin;
  private readonly v3: Pin;
  private readonly vin: Pin;
  private readonly gnd: Pin;
  private readonly ram = new Uint8Array(RAM_SIZE);
  private mode: AddressingMode = 'page';
  private colStart = 0;
  private colEnd = SSD1306_WIDTH - 1;
  private pageStart = 0;
  private pageEnd = PAGES - 1;
  private col = 0;
  private page = 0;
  private displayOn = false;
  private inverted = false;
  private entireOn = false;
  private chargePump = false;
  private segRemap = false;
  private comReverse = false;
  private contrast = 0x7f;
  private expectControl = true;
  private continuation = false;
  private isData = false;
  private pending: { command: number; args: number[] } | null = null;
  private cachedPixels: Uint8Array | null = null;

  constructor(
    id: string,
    readonly address = 0x3c,
  ) {
    super(id, 'ssd1306');
    this.sda = this.addPin('DATA');
    this.scl = this.addPin('CLK');
    this.addPin('DC');
    this.addPin('RST');
    this.addPin('CS');
    this.v3 = this.addPin('3V3');
    this.vin = this.addPin('VIN');
    this.gnd = this.addPin('GND');
    watchSupply(this, this.v3, this.gnd, { name: 'SSD1306', max: 3.7, current: () => (this.vin.voltage - this.gnd.voltage > 2 ? 0 : 0.02) });
    watchSupply(this, this.vin, this.gnd, { name: 'SSD1306', max: Infinity, current: 0.02 });
    // Breakout boards carry 4.7 kΩ I2C pull-ups to their supply.
    this.addElement(new ResistanceElement(this.sda, this.vin, I2C_MODULE_PULLUP));
    this.addElement(new ResistanceElement(this.scl, this.vin, I2C_MODULE_PULLUP));
  }

  get powered(): boolean {
    const live = (p: Pin) => (hasSource(p) ? p.voltage || 0 : 0);
    const supply = Math.max(live(this.v3), live(this.vin));
    return !this.gnd.floating && supply - this.gnd.voltage > 2.7 && this.gnd.voltage < 0.8;
  }

  i2cAddress(): number {
    return this.address;
  }

  i2cStart(): boolean {
    if (!this.powered) {
      warnUnpowered(this, t("OLED ekranın (I2C'ye cevap vermiyor)", 'OLED display (not responding to I2C)'), 'VIN', '5V');
      return false;
    }
    this.expectControl = true;
    return true;
  }

  i2cWrite(byte: number): boolean {
    if (this.expectControl) {
      this.continuation = (byte & 0x80) !== 0;
      this.isData = (byte & 0x40) !== 0;
      this.expectControl = false;
      return true;
    }
    if (this.isData) this.writeData(byte);
    else this.writeCommand(byte);
    if (this.continuation) this.expectControl = true;
    return true;
  }

  i2cRead(): number {
    return this.displayOn ? 0x00 : 0x40;
  }

  i2cStop(): void {
    this.expectControl = true;
  }

  /** Lit state of the pixel at screen position (x, y), after remap, invert and entire-display-on. */
  pixel(x: number, y: number): boolean {
    const col = this.segRemap ? x : SSD1306_WIDTH - 1 - x;
    const row = this.comReverse ? y : SSD1306_HEIGHT - 1 - y;
    const bit = (this.ram[(row >> 3) * SSD1306_WIDTH + col] >> (row & 7)) & 1;
    return this.entireOn || (bit === 1) !== this.inverted;
  }

  getState(): PartState {
    const lit = this.powered && this.displayOn && this.chargePump;
    return {
      on: lit,
      contrast: this.contrast,
      inverted: this.inverted,
      pixels: lit ? this.pixels() : new Uint8Array(RAM_SIZE),
    };
  }

  /** Page-major bitmap as shown on the panel (bit 0 = topmost row of the page); recomputed only after a change. */
  private pixels(): Uint8Array {
    if (this.cachedPixels) return this.cachedPixels;
    const out = new Uint8Array(RAM_SIZE);
    for (let y = 0; y < SSD1306_HEIGHT; y++) {
      const rowBase = (y >> 3) * SSD1306_WIDTH;
      const mask = 1 << (y & 7);
      for (let x = 0; x < SSD1306_WIDTH; x++) if (this.pixel(x, y)) out[rowBase + x] |= mask;
    }
    this.cachedPixels = out;
    return out;
  }

  private writeData(byte: number): void {
    this.ram[this.page * SSD1306_WIDTH + this.col] = byte;
    this.cachedPixels = null;
    this.advance();
  }

  private advance(): void {
    if (this.mode === 'page') {
      this.col = (this.col + 1) % SSD1306_WIDTH;
    } else if (this.mode === 'horizontal') {
      if (++this.col > this.colEnd) {
        this.col = this.colStart;
        if (++this.page > this.pageEnd) this.page = this.pageStart;
      }
    } else if (++this.page > this.pageEnd) {
      this.page = this.pageStart;
      if (++this.col > this.colEnd) this.col = this.colStart;
    }
  }

  private writeCommand(byte: number): void {
    if (this.pending) {
      this.pending.args.push(byte);
      if (this.pending.args.length >= COMMAND_ARGS[this.pending.command]) {
        const { command, args } = this.pending;
        this.pending = null;
        this.applyWithArgs(command, args);
      }
      return;
    }
    if (COMMAND_ARGS[byte] !== undefined) {
      this.pending = { command: byte, args: [] };
      return;
    }
    this.applySimple(byte);
  }

  private applySimple(byte: number): void {
    this.cachedPixels = null;
    if (byte <= 0x0f) {
      if (this.mode === 'page') this.col = (this.col & 0xf0) | byte;
    } else if (byte <= 0x1f) {
      if (this.mode === 'page') this.col = (this.col & 0x0f) | ((byte & 0x0f) << 4);
    } else if (byte >= 0xb0 && byte <= 0xb7) {
      if (this.mode === 'page') this.page = byte & 7;
    } else if (byte === 0xa0 || byte === 0xa1) this.segRemap = byte === 0xa1;
    else if (byte === 0xa4 || byte === 0xa5) this.entireOn = byte === 0xa5;
    else if (byte === 0xa6 || byte === 0xa7) this.inverted = byte === 0xa7;
    else if (byte === 0xae || byte === 0xaf) this.displayOn = byte === 0xaf;
    else if (byte === 0xc0 || byte === 0xc8) this.comReverse = byte === 0xc8;
    // 0x40-0x7F start line, 0x2E/0x2F scroll off/on, 0xE3 NOP: accepted, no visible effect modelled.
  }

  private applyWithArgs(command: number, args: number[]): void {
    this.cachedPixels = null;
    switch (command) {
      case 0x20:
        this.mode = (['horizontal', 'vertical', 'page'] as const)[args[0] & 3] ?? 'page';
        break;
      case 0x21:
        this.colStart = args[0] & 0x7f;
        this.colEnd = args[1] & 0x7f;
        this.col = this.colStart;
        break;
      case 0x22:
        this.pageStart = args[0] & 7;
        this.pageEnd = args[1] & 7;
        this.page = this.pageStart;
        break;
      case 0x81:
        this.contrast = args[0];
        break;
      case 0x8d:
        this.chargePump = (args[0] & 0x04) !== 0;
        break;
      default:
        break;
    }
  }
}
