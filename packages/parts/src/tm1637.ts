import { Part, PartState, Pin, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

const LOGIC_REFERENCE = 5;
const ACK_RESISTANCE = 100;
/** Pull-ups fitted on CLK and DIO of the usual 4-digit module; the avishorp library releases the pins to send a 1. */
const LINE_PULLUP = 10_000;
const DIGITS = 4;
const GRIDS = 6;

/** TM1637 4-digit 7-segment module: two-wire start/stop protocol, LSB first, ACK on the 9th clock. */
export class Tm1637 extends Part {
  readonly clk: Pin;
  readonly dio: Pin;
  private readonly vcc: Pin;
  private readonly gnd: Pin;
  private readonly ram = new Uint8Array(GRIDS);
  private clkHigh = false;
  private dioHigh = true;
  private driving = false;
  private inTransfer = false;
  private bitCount = 0;
  private byte = 0;
  private ackPending = false;
  private byteIndex = 0;
  private address = 0;
  private fixedAddress = false;
  private writingData = false;
  private displayOn = false;
  private brightness = 0;

  constructor(id: string) {
    super(id, 'tm1637');
    this.clk = this.addPin('CLK');
    this.dio = this.addPin('DIO');
    this.vcc = this.addPin('VCC');
    this.gnd = this.addPin('GND');
    watchSupply(this, this.vcc, this.gnd, { name: 'TM1637', max: 7, current: 0.03 });
    this.addElement(new ResistanceElement(this.clk, this.vcc, LINE_PULLUP));
    this.addElement(new ResistanceElement(this.dio, this.vcc, LINE_PULLUP));
  }

  protected onAttach(): void {
    this.clk.onChange(() => this.onClock());
    this.dio.onChange(() => this.onData());
  }

  get powered(): boolean {
    return hasSource(this.vcc) && this.vcc.voltage - this.gnd.voltage > 3 && this.gnd.voltage < 0.8;
  }

  /** Segment bytes of the four digits (bit 0 = A ... bit 6 = G, bit 7 = DP / colon on digit 2). */
  digits(): number[] {
    return Array.from(this.ram.subarray(0, DIGITS));
  }

  getState(): PartState {
    const lit = this.powered && this.displayOn;
    return {
      on: lit,
      brightness: this.brightness,
      segments: lit ? this.digits() : [0, 0, 0, 0],
    };
  }

  private onClock(): void {
    // The pull-ups make CLK change while the initial build still solves nets one by one (GND not settled yet).
    if (!this.inTransfer && !this.powered && this.sim.now > 0) {
      warnUnpowered(this, t('TM1637 modülünün (veriyi işlemiyor)', 'TM1637 module (not processing data)'), 'VCC', '5V');
      return;
    }
    const high = this.clk.isHigh(LOGIC_REFERENCE, this.clkHigh);
    if (high === this.clkHigh) return;
    this.clkHigh = high;
    if (!this.inTransfer) return;
    if (high) this.sampleBit();
    else this.afterClockFall();
  }

  private onData(): void {
    if (this.driving) return;
    const high = this.dio.isHigh(LOGIC_REFERENCE, this.dioHigh);
    if (high === this.dioHigh) return;
    this.dioHigh = high;
    if (!this.clkHigh) return;
    if (!high) this.start();
    else this.stop();
  }

  private start(): void {
    if (!this.powered) return;
    this.inTransfer = true;
    this.bitCount = 0;
    this.byte = 0;
    this.byteIndex = 0;
    this.ackPending = false;
    this.writingData = false;
  }

  private stop(): void {
    this.inTransfer = false;
    this.release();
  }

  private sampleBit(): void {
    if (this.ackPending || this.driving) return;
    if (this.dio.isHigh(LOGIC_REFERENCE, true)) this.byte |= 1 << this.bitCount;
    if (++this.bitCount === 8) this.receive(this.byte);
  }

  /** The 8th clock fall starts the ACK (DIO low); the 9th releases it. */
  private afterClockFall(): void {
    if (this.driving) {
      this.release();
      this.ackPending = false;
      this.bitCount = 0;
      this.byte = 0;
    } else if (this.bitCount === 8) {
      this.driving = true;
      this.ackPending = true;
      this.dio.drive(0, ACK_RESISTANCE);
    }
  }

  private release(): void {
    if (!this.driving) return;
    this.driving = false;
    this.dio.release();
    this.dioHigh = this.dio.isHigh(LOGIC_REFERENCE, true);
  }

  private receive(byte: number): void {
    if (this.byteIndex++ === 0) {
      this.command(byte);
    } else if (this.writingData) {
      this.ram[this.address] = byte;
      if (!this.fixedAddress) this.address = (this.address + 1) % GRIDS;
    }
  }

  private command(byte: number): void {
    const group = byte & 0xc0;
    if (group === 0x40) {
      this.fixedAddress = (byte & 0x04) !== 0;
    } else if (group === 0xc0) {
      this.address = Math.min(byte & 0x0f, GRIDS - 1);
      this.writingData = true;
    } else if (group === 0x80) {
      this.displayOn = (byte & 0x08) !== 0;
      this.brightness = byte & 0x07;
    }
  }
}
