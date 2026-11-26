import { MCU_OUTPUT_RESISTANCE, Part, PartState, Pin, SpiTarget, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

export const MAX7219_MAX_CHAIN = 4;
const LOGIC_REFERENCE = 5;

const REG_DECODE = 0x09;
const REG_INTENSITY = 0x0a;
const REG_SCAN_LIMIT = 0x0b;
const REG_SHUTDOWN = 0x0c;
const REG_TEST = 0x0f;

/** Code B font: bits are DP A B C D E F G (bit 7..0) for the values 0-9, '-', E, H, L, P and blank. */
const CODE_B = [0x7e, 0x30, 0x6d, 0x79, 0x33, 0x5b, 0x5f, 0x70, 0x7f, 0x7b, 0x01, 0x4f, 0x37, 0x0e, 0x67, 0x00];

interface Max7219Chip {
  digits: Uint8Array;
  decode: number;
  intensity: number;
  scanLimit: number;
  shutdown: boolean;
  test: boolean;
}

const newChip = (): Max7219Chip => ({
  digits: new Uint8Array(8),
  decode: 0,
  intensity: 0,
  scanLimit: 0,
  shutdown: true,
  test: false,
});

/**
 * 8x8 LED matrix driven by 1-4 daisy-chained MAX7219 (DIN, CLK, CS/LOAD). Fed either by pin-level bit-banging
 * (LedControl: CLK rising edge samples DIN, CS rising edge latches) or by the hardware SPI bus (SpiTarget).
 */
export class Max7219 extends Part implements SpiTarget {
  readonly mosi: Pin;
  readonly sck: Pin;
  readonly cs: Pin;
  /** Not wired on the module; satisfies SpiTarget (the chain only has DOUT). */
  readonly miso = new Pin(this, 'MISO');
  readonly dout: Pin;
  private readonly vcc: Pin;
  private readonly gnd: Pin;
  private readonly chips: Max7219Chip[];
  /** Shift register, one 16-bit word per chip; word[0] is the one closest to DOUT. */
  private readonly words: number[];
  private clk = false;
  private selected = false;

  constructor(
    id: string,
    readonly chain = 1,
  ) {
    super(id, 'max7219');
    this.vcc = this.addPin('VCC');
    this.gnd = this.addPin('GND');
    watchSupply(this, this.vcc, this.gnd, { name: 'MAX7219', max: 6, current: 0.03 });
    this.mosi = this.addPin('DIN');
    this.cs = this.addPin('CS');
    this.sck = this.addPin('CLK');
    this.dout = this.addPin('DOUT');
    this.chips = Array.from({ length: chain }, newChip);
    this.words = new Array<number>(chain).fill(0);
  }

  protected onAttach(): void {
    this.sck.onChange(() => this.onClock());
    this.cs.onChange(() => this.onChipSelect());
  }

  get powered(): boolean {
    return hasSource(this.vcc) && this.vcc.voltage - this.gnd.voltage > 3.5 && this.gnd.voltage < 0.8;
  }

  spiSelect(): void {}

  spiDeselect(): void {}

  spiTransfer(byte: number): number {
    for (let bit = 7; bit >= 0; bit--) this.shiftIn((byte >> bit) & 1);
    return 0;
  }

  /** Row bytes as lit on the panel for one chip (bit 7 = leftmost column), after decode, scan limit, test and shutdown. */
  rows(chip: number): number[] {
    const c = this.chips[chip];
    if (c.shutdown && !c.test) return new Array<number>(8).fill(0);
    return Array.from({ length: 8 }, (_, row) => {
      if (c.test) return 0xff;
      if (row > c.scanLimit) return 0;
      return c.decode & (1 << row) ? CODE_B[c.digits[row] & 0x0f] | (c.digits[row] & 0x80) : c.digits[row];
    });
  }

  getState(): PartState {
    const powered = this.powered;
    return {
      powered,
      chain: this.chain,
      rows: powered ? this.chips.flatMap((_, i) => this.rows(i)) : new Array<number>(8 * this.chain).fill(0),
      intensity: this.chips.map((c) => (c.test ? 15 : c.intensity)),
    };
  }

  private onClock(): void {
    const high = this.sck.isHigh(LOGIC_REFERENCE, this.clk);
    if (high === this.clk) return;
    this.clk = high;
    if (high) {
      if (!this.cs.isHigh(LOGIC_REFERENCE, true)) this.shiftIn(this.mosi.isHigh(LOGIC_REFERENCE) ? 1 : 0);
    } else {
      this.dout.drive((this.words[0] & 0x8000) !== 0 && this.powered ? this.vcc.voltage : 0, MCU_OUTPUT_RESISTANCE);
    }
  }

  private onChipSelect(): void {
    const high = this.cs.isHigh(LOGIC_REFERENCE, true);
    if (high && this.selected) this.latch();
    this.selected = !high;
  }

  private shiftIn(bit: number): void {
    for (let i = 0; i < this.words.length; i++) {
      const carry = i + 1 < this.words.length ? (this.words[i + 1] >> 15) & 1 : bit;
      this.words[i] = ((this.words[i] << 1) | carry) & 0xffff;
    }
  }

  /** LOAD: the first word shifted in sits in words[0] and belongs to the chip farthest from DIN. */
  private latch(): void {
    if (!this.powered) {
      warnUnpowered(this, t('MAX7219 modülünün (veriyi işlemiyor)', 'MAX7219 module (not processing data)'));
      return;
    }
    this.words.forEach((word, i) => this.write(this.chips[this.chips.length - 1 - i], word >> 8, word & 0xff));
  }

  private write(chip: Max7219Chip, register: number, value: number): void {
    if (register >= 1 && register <= 8) chip.digits[register - 1] = value;
    else if (register === REG_DECODE) chip.decode = value;
    else if (register === REG_INTENSITY) chip.intensity = value & 0x0f;
    else if (register === REG_SCAN_LIMIT) chip.scanLimit = value & 0x07;
    else if (register === REG_SHUTDOWN) chip.shutdown = (value & 1) === 0;
    else if (register === REG_TEST) chip.test = (value & 1) === 1;
  }
}
