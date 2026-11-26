/** 830-point solderless breadboard drawing (wokwi has no element for it); the pin names are the hole names of `Breadboard`. */
import { BoardElement, defineOnce, DEFS } from './module-art';
import type { PinSpec } from './module-art';

const PITCH = 9.6;
const COLUMNS = 63;
const RAIL_HOLES = 50;
const X0 = 24;
const W = 644;
const H = 194;
const ROW_Y: Record<string, number> = { a: 44.4, b: 54, c: 63.6, d: 73.2, e: 82.8, f: 111.6, g: 121.2, h: 130.8, i: 140.4, j: 150 };
const RAIL_Y: Record<string, number> = { tp: 12, tn: 21.6, bp: 172, bn: 181.6 };

const colX = (c: number): number => X0 + (c - 1) * PITCH;
const railX = (i: number): number => 43.6 + PITCH * (i + Math.floor(i / 5));

const PINS: PinSpec[] = [];
for (let c = 1; c <= COLUMNS; c++) for (const [row, y] of Object.entries(ROW_Y)) PINS.push({ name: `${row}${c}`, x: colX(c), y });
for (const [rail, y] of Object.entries(RAIL_Y)) for (let i = 0; i < RAIL_HOLES; i++) PINS.push({ name: `${rail}${i + 1}`, x: railX(i), y });

const FONT = 'font-family="Arial,sans-serif"';

function holes(): string {
  const d = PINS.map((p) => `M${(p.x - 1.3).toFixed(1)} ${(p.y - 1.3).toFixed(1)}h2.6v2.6h-2.6z`).join('');
  return `<path d="${d}" fill="#2a2a2a"/>`;
}

function labels(): string {
  let out = '';
  for (let c = 1; c <= COLUMNS; c++) {
    if (c !== 1 && c % 5 !== 0) continue;
    out += `<text x="${colX(c)}" y="36.5" font-size="5" fill="#7a7468" text-anchor="middle" ${FONT}>${c}</text>`;
    out += `<text x="${colX(c)}" y="161" font-size="5" fill="#7a7468" text-anchor="middle" ${FONT}>${c}</text>`;
  }
  for (const [row, y] of Object.entries(ROW_Y)) {
    out += `<text x="10" y="${y + 1.8}" font-size="5" fill="#7a7468" text-anchor="middle" ${FONT}>${row}</text>`;
    out += `<text x="${W - 10}" y="${y + 1.8}" font-size="5" fill="#7a7468" text-anchor="middle" ${FONT}>${row}</text>`;
  }
  const rail = (y: number, sign: string, color: string) =>
    `<text x="10" y="${y + 2.2}" font-size="7" font-weight="bold" fill="${color}" text-anchor="middle" ${FONT}>${sign}</text><text x="${W - 10}" y="${y + 2.2}" font-size="7" font-weight="bold" fill="${color}" text-anchor="middle" ${FONT}>${sign}</text>`;
  return out + rail(12, '+', '#c0392b') + rail(21.6, '−', '#2257b8') + rail(172, '+', '#c0392b') + rail(181.6, '−', '#2257b8');
}

class BreadboardElement extends BoardElement {
  protected readonly size = { w: W, h: H };
  protected readonly pins = PINS;

  protected body(): string {
    return `<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="4" fill="#ece7da" stroke="#b9b2a0"/>
  <rect x="20" y="95" width="${W - 40}" height="8" rx="1" fill="#d8d2c2"/>
  <line x1="${X0 - 4}" y1="7" x2="${W - X0 + 4}" y2="7" stroke="#d6453a" stroke-width="1"/>
  <line x1="${X0 - 4}" y1="27" x2="${W - X0 + 4}" y2="27" stroke="#2f6fd6" stroke-width="1"/>
  <line x1="${X0 - 4}" y1="167" x2="${W - X0 + 4}" y2="167" stroke="#d6453a" stroke-width="1"/>
  <line x1="${X0 - 4}" y1="187" x2="${W - X0 + 4}" y2="187" stroke="#2f6fd6" stroke-width="1"/>
  ${holes()}${labels()}`;
  }

  protected render(): void {
    this.root.innerHTML = `<style>:host{display:inline-block;width:${W}px;height:${H}px}</style>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${DEFS}${this.body()}</svg>`;
  }
}

defineOnce('sim-breadboard', BreadboardElement);
