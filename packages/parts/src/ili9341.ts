import { Part, PartState, Pin, SpiTarget, t } from '@sim/core';
import { hasSource, warnUnpowered, watchLogicInputs, watchSupply } from './diagnostics';

export const ILI9341_WIDTH = 240;
export const ILI9341_HEIGHT = 320;
const LOGIC_REFERENCE = 5;

const MADCTL_MY = 0x80;
const MADCTL_MX = 0x40;
const MADCTL_MV = 0x20;
const MADCTL_BGR = 0x08;

const CMD = {
  SWRESET: 0x01,
  RDDID: 0x04,
  RDDST: 0x09,
  RDDPM: 0x0a,
  RDDMADCTL: 0x0b,
  RDDCOLMOD: 0x0c,
  RDDIM: 0x0d,
  RDDSM: 0x0e,
  RDDSDR: 0x0f,
  SLPIN: 0x10,
  SLPOUT: 0x11,
  INVOFF: 0x20,
  INVON: 0x21,
  DISPOFF: 0x28,
  DISPON: 0x29,
  CASET: 0x2a,
  PASET: 0x2b,
  RAMWR: 0x2c,
  MADCTL: 0x36,
  COLMOD: 0x3a,
  RDID4: 0xd3,
} as const;

/** ILI9341 240x320 TFT on SPI with a D/C pin; the frame memory is kept as RGB565 in the orientation the user sees. */
export class Ili9341 extends Part implements SpiTarget {
  readonly mosi: Pin;
  readonly miso: Pin;
  readonly sck: Pin;
  readonly cs: Pin;
  readonly dc: Pin;
  private readonly vcc: Pin;
  private readonly gnd: Pin;
  private readonly backlightPin: Pin;
  private readonly frame = new Uint16Array(ILI9341_WIDTH * ILI9341_HEIGHT);
  private version = 0;
  private reportedVersion = -1;
  private command = 0;
  private paramIndex = 0;
  private params = [0, 0, 0, 0];
  private sleeping = true;
  private displayOn = false;
  private inverted = false;
  private madctl = 0;
  private colmod = 0x66;
  private colStart = 0;
  private colEnd = ILI9341_WIDTH - 1;
  private pageStart = 0;
  private pageEnd = ILI9341_HEIGHT - 1;
  private col = 0;
  private page = 0;
  private readonly pendingBytes = [0, 0, 0];
  private pendingCount = 0;
  private reply: number[] = [];
  private backlightWarned = false;

  constructor(id: string) {
    super(id, 'ili9341');
    this.vcc = this.addPin('VCC');
    this.gnd = this.addPin('GND');
    watchSupply(this, this.vcc, this.gnd, { name: 'ILI9341', max: Infinity, current: 0.08 });
    this.cs = this.addPin('CS');
    this.addPin('RST');
    this.dc = this.addPin('D/C');
    this.mosi = this.addPin('MOSI');
    this.sck = this.addPin('SCK');
    this.backlightPin = this.addPin('LED');
    this.miso = this.addPin('MISO');
    watchLogicInputs(this, [this.cs, this.dc, this.mosi, this.sck], 'ILI9341');
  }

  get powered(): boolean {
    return hasSource(this.vcc) && this.vcc.voltage - this.gnd.voltage > 2.7 && this.gnd.voltage < 0.8;
  }

  get backlight(): boolean {
    return this.powered && this.backlightPin.voltage - this.gnd.voltage > 2;
  }

  /** RGB565 value at panel position (x, y) as the user sees the module (portrait, top-left origin). */
  pixel(x: number, y: number): number {
    return this.frame[y * ILI9341_WIDTH + x];
  }

  /** Frame memory is copied into the state only when it changed since the previous snapshot. */
  getState(): PartState {
    const changed = this.version !== this.reportedVersion;
    this.reportedVersion = this.version;
    return {
      powered: this.powered,
      on: this.powered && this.displayOn && !this.sleeping,
      backlight: this.backlight,
      inverted: this.inverted,
      // BGR set = panel shows RGB565 data as sent (Adafruit/TFT_eSPI init); cleared = red and blue swap
      bgr: (this.madctl & MADCTL_BGR) !== 0,
      version: this.version,
      ...(changed ? { pixels: this.frame.slice() } : {}),
    };
  }

  spiSelect(): void {
    this.pendingCount = 0;
  }

  spiDeselect(): void {}

  spiTransfer(byte: number): number {
    if (!this.powered) {
      warnUnpowered(this, t('TFT ekranın (veriyi işlemiyor)', 'TFT display (not processing data)'), 'VCC', t('3.3V veya 5V', '3.3V or 5V'));
      return 0xff;
    }
    if (!this.dc.isHigh(LOGIC_REFERENCE)) {
      this.startCommand(byte);
      return 0;
    }
    if (this.command === CMD.RAMWR) {
      this.writePixelByte(byte);
      return 0;
    }
    if (this.paramIndex < this.params.length) this.params[this.paramIndex] = byte;
    this.paramIndex++;
    this.applyParam();
    return this.reply.length > 0 ? this.reply.shift()! : 0;
  }

  private startCommand(command: number): void {
    this.command = command;
    this.paramIndex = 0;
    this.pendingCount = 0;
    this.reply = this.readReply(command);
    switch (command) {
      case CMD.SWRESET:
        this.reset();
        break;
      case CMD.SLPIN:
        this.sleeping = true;
        break;
      case CMD.SLPOUT:
        this.sleeping = false;
        break;
      case CMD.INVOFF:
      case CMD.INVON:
        this.inverted = command === CMD.INVON;
        this.version++;
        break;
      case CMD.DISPOFF:
        this.displayOn = false;
        break;
      case CMD.DISPON:
        this.displayOn = true;
        this.warnBacklight();
        break;
      case CMD.RAMWR:
        this.col = this.colStart;
        this.page = this.pageStart;
        break;
      default:
        break;
    }
  }

  private applyParam(): void {
    const [a, b, c, d] = this.params;
    const n = this.paramIndex;
    switch (this.command) {
      case CMD.CASET:
        if (n === 2) this.colStart = this.col = Math.min(((a << 8) | b), 0x1ff);
        if (n === 4) this.colEnd = Math.min((c << 8) | d, 0x1ff);
        break;
      case CMD.PASET:
        if (n === 2) this.pageStart = this.page = Math.min(((a << 8) | b), 0x1ff);
        if (n === 4) this.pageEnd = Math.min((c << 8) | d, 0x1ff);
        break;
      case CMD.MADCTL:
        this.madctl = a;
        this.version++;
        break;
      case CMD.COLMOD:
        this.colmod = a;
        break;
      default:
        break;
    }
  }

  private reset(): void {
    this.sleeping = true;
    this.displayOn = false;
    this.inverted = false;
    this.madctl = 0;
    this.colmod = 0x66;
    this.colStart = 0;
    this.colEnd = ILI9341_WIDTH - 1;
    this.pageStart = 0;
    this.pageEnd = ILI9341_HEIGHT - 1;
    this.version++;
  }

  /** Bytes returned (in order) while the host clocks out the data phase of a read command. */
  private readReply(command: number): number[] {
    const powerMode = 0x80 | (this.sleeping ? 0 : 0x10) | (this.displayOn ? 0x04 : 0);
    switch (command) {
      case CMD.RDDID:
        return [0, 0x00, 0x93, 0x41];
      case CMD.RDID4:
        return [0, 0x00, 0x93, 0x41];
      case CMD.RDDST:
        return [0, 0x61, 0x00, 0x00, 0x00];
      case CMD.RDDPM:
        return [powerMode];
      case CMD.RDDMADCTL:
        return [this.madctl];
      case CMD.RDDCOLMOD:
        return [this.colmod];
      case CMD.RDDIM:
        return [this.inverted ? 0x20 : 0x00];
      case CMD.RDDSM:
        return [0x00];
      case CMD.RDDSDR:
        return [this.sleeping ? 0x00 : 0xc0];
      default:
        return [];
    }
  }

  private writePixelByte(byte: number): void {
    const bytes = this.pendingBytes;
    bytes[this.pendingCount++] = byte;
    const eighteenBit = (this.colmod & 0x07) === 0x06;
    if (this.pendingCount < (eighteenBit ? 3 : 2)) return;
    this.pendingCount = 0;
    this.putPixel(eighteenBit ? ((bytes[0] & 0xf8) << 8) | ((bytes[1] & 0xfc) << 3) | (bytes[2] >> 3) : (bytes[0] << 8) | bytes[1]);
  }

  private putPixel(color: number): void {
    const mv = (this.madctl & MADCTL_MV) !== 0;
    const gx = mv ? this.page : this.col;
    const gy = mv ? this.col : this.page;
    if (gx < ILI9341_WIDTH && gy < ILI9341_HEIGHT) {
      // Frame memory holds the picture as seen on the module; Adafruit's rotation 0 (MX|BGR) is upright, so MX means "not mirrored".
      const x = this.madctl & MADCTL_MX ? gx : ILI9341_WIDTH - 1 - gx;
      const y = this.madctl & MADCTL_MY ? ILI9341_HEIGHT - 1 - gy : gy;
      this.frame[y * ILI9341_WIDTH + x] = color;
      this.version++;
    }
    if (++this.col > this.colEnd) {
      this.col = this.colStart;
      if (++this.page > this.pageEnd) this.page = this.pageStart;
    }
  }

  private warnBacklight(): void {
    if (this.backlightWarned || this.backlight) return;
    this.backlightWarned = true;
    this.sim.circuit.warn(
      `${this.id}:backlight`,
      t(
        `${this.id}: ekran açıldı ama LED (arka ışık) pini beslenmiyor, ekran karanlık görünür.`,
        `${this.id}: display turned on, but the LED (backlight) pin is unpowered, so the screen appears dark.`,
      ),
      'info',
      {
        partId: this.id,
        hint: t(
          'LED pinini 3.3V veya 5V pinine bağla (çoğu modülde dahili direnç/transistör vardır). Modül VCC ve GND de bağlı olmalı.',
          'Connect the LED pin to 3.3V or 5V (most modules have an onboard resistor/transistor). Module VCC and GND must also be connected.',
        ),
      },
    );
  }
}
