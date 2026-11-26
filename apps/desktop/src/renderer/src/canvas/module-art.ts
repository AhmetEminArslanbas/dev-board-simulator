/**
 * Shared SVG drawing helpers and base class for the module/breakout drawings (wokwi has no element for them).
 * Every board exposes `pinInfo` like wokwi parts; pin names are the contract with packages/parts and diagram.json.
 */
export type LedMode = 'off' | 'on' | 'fast' | 'double' | 'slow' | 'pps';

export interface PinSpec {
  name: string;
  x: number;
  y: number;
  /** Silkscreen text when it differs from the pin name. */
  label?: string;
  /** Label runs downward from the pin instead of upward. */
  down?: boolean;
  /** Where the label starts when it must clear a part drawn around the pin (screw terminals). */
  labelY?: number;
  /** `header`: soldered pin header, `pad`: castellated edge pad, `none`: only the label (screw terminals, wires). */
  style?: 'header' | 'pad' | 'none';
}

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const shade = (hex: string, factor: number): string => {
  const n = parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor))).toString(16).padStart(2, '0');
  return `#${c(n >> 16)}${c((n >> 8) & 255)}${c(n & 255)}`;
};

export const LED_STYLE = `
@keyframes blink{0%,50%{opacity:1}50.01%,100%{opacity:.08}}
@keyframes dbl{0%,8%{opacity:1}8.01%,16%{opacity:.08}16.01%,24%{opacity:1}24.01%,100%{opacity:.08}}
@keyframes pps{0%,12%{opacity:1}12.01%,100%{opacity:.05}}
.lit-on{opacity:1}
.lit-fast{animation:blink .5s steps(1,end) infinite}
.lit-slow{animation:blink 2s steps(1,end) infinite}
.lit-double{animation:dbl 2s steps(1,end) infinite}
.lit-pps{animation:pps 1s steps(1,end) infinite}`;

export const DEFS = `<defs>
<filter id="glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="2"/></filter>
<linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f3f5"/><stop offset=".5" stop-color="#a9b1ba"/><stop offset="1" stop-color="#dfe3e7"/></linearGradient>
<linearGradient id="metalV" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef0f2"/><stop offset=".55" stop-color="#9aa3ad"/><stop offset="1" stop-color="#cfd5db"/></linearGradient>
</defs>`;

const FONT = 'font-family="Arial,Helvetica,sans-serif"';
const MONO = 'font-family="Consolas,Menlo,monospace"';

export const pcb = (w: number, h: number, color: string): string =>
  `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="3" fill="${color}" stroke="${shade(color, 0.55)}"/>`;

export const hole = (x: number, y: number): string =>
  `<circle cx="${x}" cy="${y}" r="2.8" fill="#d9b44a"/><circle cx="${x}" cy="${y}" r="1.7" fill="#0c0e10"/>`;

export const silk = (x: number, y: number, text: string, size = 5, extra = ''): string =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="#f4f4f4" ${FONT} ${extra}>${esc(text)}</text>`;

export const smd = (x: number, y: number, w: number, h: number, fill = '#1c1c1c'): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".4" fill="${fill}"/>`;

/** SMD resistor (black body) or capacitor (tan body) with silver end caps. */
export const passive = (x: number, y: number, kind: 'r' | 'c', vertical = false): string => {
  const [w, h] = vertical ? [2.2, 4.2] : [4.2, 2.2];
  const body = kind === 'r' ? '#202020' : '#a88c58';
  const cap = vertical
    ? `<rect x="${x}" y="${y}" width="${w}" height="1" fill="#cfd3d6"/><rect x="${x}" y="${y + h - 1}" width="${w}" height="1" fill="#cfd3d6"/>`
    : `<rect x="${x}" y="${y}" width="1" height="${h}" fill="#cfd3d6"/><rect x="${x + w - 1}" y="${y}" width="1" height="${h}" fill="#cfd3d6"/>`;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${body}"/>${cap}`;
};

/** Black IC with legs along the long sides and a pin-1 dot. */
export const ic = (x: number, y: number, w: number, h: number, text = '', fontSize = 3.4): string => {
  const legs: string[] = [];
  const pitch = 2.6;
  if (w >= h) {
    for (let px = x + 1.4; px < x + w - 1.4; px += pitch) {
      legs.push(`<rect x="${px}" y="${y - 1.2}" width="1.1" height="1.4" fill="#c9ced3"/><rect x="${px}" y="${y + h - 0.2}" width="1.1" height="1.4" fill="#c9ced3"/>`);
    }
  } else {
    for (let py = y + 1.4; py < y + h - 1.4; py += pitch) {
      legs.push(`<rect x="${x - 1.2}" y="${py}" width="1.4" height="1.1" fill="#c9ced3"/><rect x="${x + w - 0.2}" y="${py}" width="1.4" height="1.1" fill="#c9ced3"/>`);
    }
  }
  const label = text ? `<text x="${x + w / 2}" y="${y + h / 2 + fontSize / 3}" font-size="${fontSize}" fill="#aab2ba" text-anchor="middle" ${FONT}>${esc(text)}</text>` : '';
  return `${legs.join('')}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx=".8" fill="#17191c" stroke="#2c3036" stroke-width=".4"/><circle cx="${x + 1.8}" cy="${y + 1.8}" r=".6" fill="#555b62"/>${label}`;
};

/** SMD LED with a glow when lit; `mode` may also be a blink pattern. */
export const led = (cx: number, cy: number, color: string, mode: LedMode | boolean): string => {
  const m: LedMode = mode === true ? 'on' : mode === false ? 'off' : mode;
  const housing = `<rect x="${cx - 2.6}" y="${cy - 1.7}" width="5.2" height="3.4" rx=".6" fill="${shade(color, 0.3)}" stroke="#101010" stroke-width=".3"/>`;
  if (m === 'off') return housing;
  return (
    housing +
    `<g class="lit-${m}"><circle cx="${cx}" cy="${cy}" r="6" fill="${color}" filter="url(#glow)" opacity=".9"/>` +
    `<rect x="${cx - 2.6}" y="${cy - 1.7}" width="5.2" height="3.4" rx=".6" fill="${color}"/>` +
    `<rect x="${cx - 1.6}" y="${cy - 1}" width="2" height="1" fill="#fff" opacity=".8"/></g>`
  );
};

/** Metal RF shield / can with printed text lines (first line bold). */
export const shield = (x: number, y: number, w: number, h: number, lines: string[], size = 6): string => {
  const cy = y + h / 2 - ((lines.length - 1) * (size + 1.5)) / 2 + size / 3;
  const text = lines
    .map((l, i) => `<text x="${x + w / 2}" y="${cy + i * (size + 1.5)}" font-size="${i === 0 ? size : size - 1.5}" fill="#2b323a" text-anchor="middle" ${FONT} ${i === 0 ? 'font-weight="bold"' : ''}>${esc(l)}</text>`)
    .join('');
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.2" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/>` +
    `<rect x="${x + 1.5}" y="${y + 1.5}" width="${w - 3}" height="${h - 3}" rx=".8" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".5"/>` +
    text
  );
};

/** Blue screw terminal block; returns pole centres via `terminalX`. */
export const terminal = (x: number, y: number, poles: number, pitch: number, h: number, color = '#2f6fd6'): string => {
  let out = `<rect x="${x}" y="${y}" width="${poles * pitch}" height="${h}" rx="1" fill="${color}" stroke="${shade(color, 0.5)}" stroke-width=".6"/>`;
  for (let i = 0; i < poles; i++) {
    const cx = x + pitch * (i + 0.5);
    const cy = y + h * 0.36;
    const r = Math.min(pitch * 0.3, h * 0.26);
    out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#metal)" stroke="#59616a" stroke-width=".5"/><line x1="${cx - r * 0.7}" y1="${cy - r * 0.3}" x2="${cx + r * 0.7}" y2="${cy + r * 0.3}" stroke="#3a4048" stroke-width="1"/>`;
    out += `<rect x="${cx - pitch * 0.3}" y="${y + h - 4.2}" width="${pitch * 0.6}" height="3" rx=".5" fill="#0d1014"/>`;
  }
  return out;
};

const LABEL_STYLE = 'stroke="#000" stroke-width=".7" stroke-linejoin="round" style="paint-order:stroke" font-weight="bold"';

/** Header strips, edge pads and the vertical pin names. `hot` names are drawn red (an active interrupt line). */
export const pinMarks = (pins: PinSpec[], hot: string[] = []): string => {
  let out = '';
  const rows = new Map<number, PinSpec[]>();
  for (const p of pins) {
    if ((p.style ?? 'header') !== 'header') continue;
    rows.set(p.y, [...(rows.get(p.y) ?? []), p]);
  }
  for (const [y, row] of rows) {
    const sorted = [...row].sort((a, b) => a.x - b.x);
    let start = 0;
    for (let i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && sorted[i].x - sorted[i - 1].x <= 20) continue;
      const group = sorted.slice(start, i);
      const x0 = group[0].x - 4.5;
      const x1 = group[group.length - 1].x + 4.5;
      out += `<rect x="${x0}" y="${y - 4}" width="${x1 - x0}" height="8" rx=".8" fill="#14171a" stroke="#000" stroke-width=".4"/>`;
      for (const p of group) out += `<rect x="${p.x - 1.6}" y="${p.y - 1.6}" width="3.2" height="3.2" fill="#e3c25a" stroke="#8a6d1a" stroke-width=".3"/>`;
      start = i;
    }
  }
  for (const p of pins) {
    if (p.style === 'pad') out += `<rect x="${p.x - 2.8}" y="${p.y - 4}" width="5.6" height="6" fill="#d9b44a"/><circle cx="${p.x}" cy="${p.y + 2}" r="1.7" fill="#0c0e10"/>`;
  }
  for (const p of pins) {
    const label = p.label ?? p.name.replace(/\.\d+$/, '');
    if (!label) continue;
    const fill = hot.includes(p.name) ? '#ff6b6b' : '#ffffff';
    const transform = p.down ? `translate(${p.x - 1.9},${p.labelY ?? p.y + 7}) rotate(90)` : `translate(${p.x + 1.9},${p.labelY ?? p.y - 7}) rotate(-90)`;
    out += `<text transform="${transform}" font-size="5.6" fill="${fill}" ${FONT} ${LABEL_STYLE}>${esc(label)}</text>`;
  }
  return out;
};

export const infoHeight = (lines: number): number => lines * 6.6 + 3.4;

/** Dark status strip with monospace lines (simulator readout, not part of the real module). */
export const infoBox = (x: number, y: number, w: number, lines: string[], color = '#9dff9d'): string => {
  if (!lines.length) return '';
  const h = infoHeight(lines.length);
  const text = lines.map((l, i) => `<text x="2.2" y="${5.3 + i * 6.6}" font-size="5" fill="${color}" ${MONO}>${esc(l)}</text>`).join('');
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" overflow="hidden"><rect width="${w}" height="${h}" rx="1.5" fill="#0a1a12" stroke="#2b4a38" stroke-width=".5"/>${text}</svg>`;
};

/** Meander PCB antenna path starting at (x, y) going right then back, `runs` zigzags tall. */
export const meander = (x: number, y: number, w: number, runs: number, step = 3): string => {
  let d = `M${x} ${y}`;
  for (let i = 0; i < runs; i++) d += ` H${i % 2 === 0 ? x + w : x} v${step}`;
  return `<path d="${d}" fill="none" stroke="#d9b44a" stroke-width="1.1" stroke-linejoin="round"/>`;
};

export interface BoardSize {
  w: number;
  h: number;
}

export abstract class BoardElement extends HTMLElement {
  protected readonly root = this.attachShadow({ mode: 'open' });
  protected abstract readonly size: BoardSize;
  protected abstract readonly pins: PinSpec[];
  private readonly store = new Map<string, unknown>();

  protected abstract body(): string;

  get pinInfo() {
    return this.pins.map((p) => ({ name: p.name, x: p.x, y: p.y, signals: [] as never[] }));
  }

  /** Simulator readout lines drawn on the module. */
  set info(lines: string[]) {
    this.put('info', lines);
  }

  set powered(value: boolean) {
    this.put('powered', !!value);
  }

  connectedCallback(): void {
    this.render();
  }

  protected put(key: string, value: unknown): void {
    if (JSON.stringify(this.store.get(key)) === JSON.stringify(value)) return;
    this.store.set(key, value);
    if (this.isConnected) this.render();
  }

  protected val<T>(key: string, fallback: T): T {
    return (this.store.get(key) as T | undefined) ?? fallback;
  }

  protected get lines(): string[] {
    return this.val<string[]>('info', []);
  }

  protected get isPowered(): boolean {
    return this.val('powered', false);
  }

  protected hotPins(): string[] {
    return [];
  }

  protected render(): void {
    const { w, h } = this.size;
    this.root.innerHTML = `
<style>:host{display:inline-block;width:${w}px;height:${h}px}${LED_STYLE}</style>
<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${DEFS}${this.body()}${pinMarks(this.pins, this.hotPins())}</svg>`;
  }
}

export const defineOnce = (tag: string, ctor: CustomElementConstructor): void => {
  if (!customElements.get(tag)) customElements.define(tag, ctor);
};

/** Evenly spaced pins on one row. */
export const row = (names: string[], x0: number, pitch: number, y: number, extra: Partial<PinSpec> = {}): PinSpec[] =>
  names.map((name, i) => ({ name, x: x0 + i * pitch, y, ...extra }));
