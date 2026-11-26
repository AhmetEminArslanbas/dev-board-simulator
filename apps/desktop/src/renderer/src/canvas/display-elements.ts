/** Drawings for the MAX7219 matrix and the TM1637 module (wokwi elements 1.9 has neither); both expose `pinInfo` like wokwi parts. */
import { pinMarks } from './module-art';

const pinSvg = (x: number, y: number, label: string): string => pinMarks([{ name: label, x, y }]);

const MODULE_WIDTH = 76;
const MODULE_HEIGHT = 112;
const CELL = 7.5;
const GRID_X = 8;
const GRID_Y = 6;
const MAX_PIN_Y = 106;
const MAX_INPUT_PINS = ['VCC', 'GND', 'DIN', 'CS', 'CLK'];

class Max7219Element extends HTMLElement {
  private chainLength = 1;
  private rowBytes: number[] = [];
  private levels: number[] = [];
  private dots: SVGCircleElement[] = [];
  private readonly root = this.attachShadow({ mode: 'open' });

  get chain(): number {
    return this.chainLength;
  }

  set chain(value: number) {
    const next = Math.max(1, Math.min(4, Math.round(value) || 1));
    if (next === this.chainLength) return;
    this.chainLength = next;
    if (this.isConnected) this.build();
  }

  get pinInfo(): { name: string; x: number; y: number; signals: never[] }[] {
    const input = MAX_INPUT_PINS.map((name, i) => ({ name, x: 10 + i * 10, y: MAX_PIN_Y, signals: [] as never[] }));
    return [...input, { name: 'DOUT', x: this.chainLength * MODULE_WIDTH - 10, y: MAX_PIN_Y, signals: [] as never[] }];
  }

  set rows(value: number[]) {
    this.rowBytes = value;
    this.paint();
  }

  set intensity(value: number[]) {
    this.levels = value;
    this.paint();
  }

  connectedCallback(): void {
    this.build();
  }

  private build(): void {
    const width = this.chainLength * MODULE_WIDTH;
    let dots = '';
    for (let m = 0; m < this.chainLength; m++) {
      dots += `<rect x="${m * MODULE_WIDTH + 1}" y="0" width="${MODULE_WIDTH - 2}" height="${MODULE_HEIGHT - 4}" rx="3" fill="#2d6a2d"/>`;
      dots += `<rect x="${m * MODULE_WIDTH + GRID_X - 3}" y="${GRID_Y - 3}" width="${CELL * 8 + 6}" height="${CELL * 8 + 6}" rx="2" fill="#111"/>`;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const cx = m * MODULE_WIDTH + GRID_X + c * CELL + CELL / 2;
          const cy = GRID_Y + r * CELL + CELL / 2;
          dots += `<circle cx="${cx}" cy="${cy}" r="2.8" fill="#ff2a2a" fill-opacity="0.12"/>`;
        }
      }
    }
    const pins = this.pinInfo.map((p) => pinSvg(p.x, p.y, p.name)).join('');
    this.root.innerHTML = `
<style>:host{display:inline-block;width:${width}px;height:${MODULE_HEIGHT}px}</style>
<svg width="${width}" height="${MODULE_HEIGHT}" viewBox="0 0 ${width} ${MODULE_HEIGHT}" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  ${dots}
  <text x="${width / 2}" y="${MODULE_HEIGHT - 34}" font-size="6" fill="#cfe9cf" text-anchor="middle">MAX7219</text>
  ${pins}
</svg>`;
    this.dots = Array.from(this.root.querySelectorAll('circle'));
    this.paint();
  }

  private paint(): void {
    if (!this.dots.length) return;
    for (let m = 0; m < this.chainLength; m++) {
      const level = this.levels[m] ?? 0;
      const opacity = 0.45 + (0.55 * level) / 15;
      for (let r = 0; r < 8; r++) {
        const byte = this.rowBytes[m * 8 + r] ?? 0;
        for (let c = 0; c < 8; c++) {
          const dot = this.dots[m * 64 + r * 8 + c];
          dot.setAttribute('fill-opacity', byte & (0x80 >> c) ? String(opacity) : '0.12');
        }
      }
    }
  }
}

const TM_WIDTH = 124;
const TM_HEIGHT = 92;
const TM_PIN_Y = 86;
const TM_PINS = ['CLK', 'DIO', 'VCC', 'GND'];
const DIGIT_X = [14, 38, 62, 86];
const DIGIT_Y = 12;
// Segment rectangles A..G inside a 16 x 30 digit cell: [x, y, width, height].
const SEGMENT_RECTS: [number, number, number, number][] = [
  [3, 0, 10, 3],
  [13, 2, 3, 12],
  [13, 16, 3, 12],
  [3, 27, 10, 3],
  [0, 16, 3, 12],
  [0, 2, 3, 12],
  [3, 13.5, 10, 3],
];

class Tm1637Element extends HTMLElement {
  private lit: number[] = [0, 0, 0, 0];
  private bright = 7;
  private active = false;
  private segmentEls: SVGRectElement[] = [];
  private dotEls: SVGElement[] = [];
  private readonly root = this.attachShadow({ mode: 'open' });

  readonly pinInfo = TM_PINS.map((name, i) => ({ name, x: 12 + i * 12, y: TM_PIN_Y, signals: [] as never[] }));

  set segments(value: number[]) {
    this.lit = value;
    this.paint();
  }

  set on(value: boolean) {
    this.active = value;
    this.paint();
  }

  set brightness(value: number) {
    this.bright = value;
    this.paint();
  }

  connectedCallback(): void {
    let digits = '';
    DIGIT_X.forEach((x, d) => {
      digits += SEGMENT_RECTS.map(
        ([sx, sy, w, h]) => `<rect class="seg" x="${x + sx}" y="${DIGIT_Y + sy}" width="${w}" height="${h}" rx="1" fill="#ff2a2a" fill-opacity="0.1"/>`,
      ).join('');
      if (d === 1) {
        digits += `<circle class="dot" cx="${x + 21}" cy="${DIGIT_Y + 9}" r="1.8" fill="#ff2a2a" fill-opacity="0.1"/>`;
        digits += `<circle class="dot" cx="${x + 21}" cy="${DIGIT_Y + 21}" r="1.8" fill="#ff2a2a" fill-opacity="0.1"/>`;
      } else {
        digits += `<circle class="dot" cx="${x + 19}" cy="${DIGIT_Y + 29}" r="1.8" fill="#ff2a2a" fill-opacity="0.1"/>`;
      }
    });
    const pins = this.pinInfo.map((p) => pinSvg(p.x, p.y, p.name)).join('');
    this.root.innerHTML = `
<style>:host{display:inline-block;width:${TM_WIDTH}px;height:${TM_HEIGHT}px}</style>
<svg width="${TM_WIDTH}" height="${TM_HEIGHT}" viewBox="0 0 ${TM_WIDTH} ${TM_HEIGHT}" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  <rect x="0" y="0" width="${TM_WIDTH}" height="${TM_HEIGHT - 4}" rx="3" fill="#1b1b1b"/>
  <rect x="6" y="6" width="${TM_WIDTH - 12}" height="42" rx="2" fill="#0a0a0a"/>
  ${digits}
  <text x="${TM_WIDTH - 8}" y="${TM_HEIGHT - 30}" font-size="6" fill="#aaa" text-anchor="end">TM1637</text>
  ${pins}
</svg>`;
    this.segmentEls = Array.from(this.root.querySelectorAll('rect.seg'));
    this.dotEls = Array.from(this.root.querySelectorAll('.dot'));
    this.paint();
  }

  private paint(): void {
    if (!this.segmentEls.length) return;
    const opacity = String(0.5 + (0.5 * this.bright) / 7);
    const value = (on: boolean) => (this.active && on ? opacity : '0.1');
    this.segmentEls.forEach((el, i) => el.setAttribute('fill-opacity', value((((this.lit[(i / 7) | 0] ?? 0) >> i % 7) & 1) === 1)));
    // dot elements: digit 1 owns two (colon), the other digits one each, all driven by bit 7
    const dotOwner = [0, 1, 1, 2, 3];
    this.dotEls.forEach((el, i) => el.setAttribute('fill-opacity', value(((this.lit[dotOwner[i]] ?? 0) & 0x80) !== 0)));
  }
}

if (!customElements.get('sim-max7219')) customElements.define('sim-max7219', Max7219Element);
if (!customElements.get('sim-tm1637')) customElements.define('sim-tm1637', Tm1637Element);

export {};
