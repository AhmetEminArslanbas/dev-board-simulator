/** Raspberry Pi Pico drawing (wokwi-elements has no Pico); exposes `pinInfo` like wokwi parts. */
import { PICO_LEFT_PINS, PICO_RIGHT_PINS } from '@sim/mcu-rp2040/src/boards'; // not the package root: that would pull the emulator into the UI bundle

const W = 80;
const H = 197;
const PITCH = 9.6;
const TOP = 8.5;
const LEFT_X = 6.4; // rows are 0.7" apart, like the real board
const RIGHT_X = W - LEFT_X;

const pinY = (index: number): number => TOP + index * PITCH;

const FONT = 'font-family="Arial,Helvetica,sans-serif"';

const silk = (x: number, y: number, s: string, size: number, anchor = 'middle', fill = '#f4f4f4', extra = ''): string =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" ${FONT} ${extra}>${s}</text>`;

const passive = (x: number, y: number, w = 4.4, h = 2.4): string =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#1c1c1c"/><rect x="${x}" y="${y}" width="1" height="${h}" fill="#cfd3d6"/><rect x="${x + w - 1}" y="${y}" width="1" height="${h}" fill="#cfd3d6"/>`;

const usbMicro = (): string =>
  `<rect x="29" y="0" width="22" height="19" rx="1.5" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/>
  <path d="M31 2.2 H49 L47.6 8.6 H32.4 Z" fill="#0c0d0f"/><rect x="33" y="6" width="14" height="2.2" fill="#2b2f34"/>
  <rect x="31" y="11" width="18" height="5" rx="1" fill="#9aa3ad" opacity=".55"/>`;

const castle = (x: number, y: number, square: boolean): string =>
  square
    ? `<rect x="${x - 2.6}" y="${y - 2.6}" width="5.2" height="5.2" fill="#d9b44a"/><circle cx="${x}" cy="${y}" r="1.2" fill="#0c0e10"/>`
    : `<circle cx="${x}" cy="${y}" r="2.7" fill="#d9b44a"/><circle cx="${x}" cy="${y}" r="1.2" fill="#0c0e10"/>`;

class PiPicoElement extends HTMLElement {
  private lit = false;
  private readonly root = this.attachShadow({ mode: 'open' });

  readonly pinInfo = [
    ...PICO_LEFT_PINS.map((name, i) => ({ name, x: LEFT_X, y: pinY(i), signals: [] })),
    ...PICO_RIGHT_PINS.map((name, i) => ({ name, x: RIGHT_X, y: pinY(i), signals: [] })),
  ];

  get led(): boolean {
    return this.lit;
  }

  set led(value: boolean) {
    if (value === this.lit) return;
    this.lit = value;
    this.render();
  }

  connectedCallback(): void {
    this.render();
  }

  private render(): void {
    const pads = (names: string[], x: number, anchor: 'start' | 'end') =>
      names
        .map((n, i) => {
          const y = pinY(i);
          const gnd = n.startsWith('GND') || n === 'AGND';
          const label = n.replace(/\.\d$/, '');
          const fill = gnd ? '#9aa0a6' : '#fff';
          return `${castle(x, y, gnd)}<text x="${anchor === 'start' ? x + 5.4 : x - 5.4}" y="${y + 1.5}" font-size="4.3" fill="${fill}" text-anchor="${anchor}" ${FONT} font-weight="bold">${label}</text>`;
        })
        .join('');
    const led = this.lit
      ? `<circle cx="25" cy="24" r="7" fill="#5dff3a" filter="url(#glow)" opacity=".9"/><rect x="22.6" y="22.6" width="4.8" height="2.8" rx=".5" fill="#9bff7a"/>`
      : `<rect x="22.6" y="22.6" width="4.8" height="2.8" rx=".5" fill="#2c5a30" stroke="#101010" stroke-width=".3"/>`;
    this.root.innerHTML = `
<style>:host{display:inline-block;width:${W}px;height:${H}px}svg{display:block}</style>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <filter id="glow" x="-150%" y="-150%" width="400%" height="400%"><feGaussianBlur stdDeviation="2"/></filter>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f3f5"/><stop offset=".5" stop-color="#a9b1ba"/><stop offset="1" stop-color="#dfe3e7"/></linearGradient>
  </defs>
  <rect x="0.4" y="3" width="${W - 0.8}" height="${H - 3.4}" rx="4" fill="#0b6b3a" stroke="#064d28" stroke-width=".6"/>
  <circle cx="29" cy="188" r="2.6" fill="#0a0a0a" stroke="#d9d9d9" stroke-width=".7"/><circle cx="51" cy="188" r="2.6" fill="#0a0a0a" stroke="#d9d9d9" stroke-width=".7"/>
  ${usbMicro()}
  ${led}
  <rect x="40" y="23" width="16" height="12" rx="1" fill="#bfc3c7" stroke="#7d8388" stroke-width=".5"/>
  <circle cx="48" cy="29" r="3.6" fill="#f2f2f2" stroke="#8a8f94" stroke-width=".5"/>
  ${silk(47, 41, 'BOOTSEL', 3.2, 'end')}
  <rect x="27" y="74" width="26" height="26" rx="1" fill="#16181b" stroke="#2c3036" stroke-width=".5"/>
  <circle cx="30.4" cy="77.4" r="1" fill="#555b62"/>
  ${silk(40, 84, 'RP2040', 4.6, 'middle', '#aab2ba', 'font-weight="bold"')}
  ${silk(40, 90, 'Raspberry Pi', 2.8, 'middle', '#7e868e')}
  ${silk(40, 94, '2020', 2.8, 'middle', '#7e868e')}
  <rect x="49" y="112" width="18" height="12" rx="1" fill="#16181b" stroke="#2c3036" stroke-width=".4"/>
  ${silk(58, 119.5, 'W25Q16', 3.2, 'middle', '#aab2ba')}
  <rect x="26" y="110" width="13" height="10" rx="1" fill="#c9ced3" stroke="#7d8388" stroke-width=".5"/>
  <rect x="26" y="110" width="3.5" height="3.2" fill="#8a9097"/><rect x="35.5" y="116.8" width="3.5" height="3.2" fill="#8a9097"/>
  ${passive(26, 124)}${passive(32, 124)}${passive(26, 128)}${passive(32, 128)}${passive(52, 128)}${passive(52, 132)}
  <rect x="26" y="136" width="8" height="8" rx="1" fill="#2a2d31" stroke="#555" stroke-width=".4"/>
  ${silk(40, 150, 'Raspberry Pi', 4, 'middle', '#f4f4f4', 'font-weight="bold"')}
  ${silk(40, 158, 'Pico', 7, 'middle', '#f4f4f4', 'font-weight="bold"')}
  <rect x="28" y="174" width="24" height="8" rx="1" fill="#0a5530"/>
  <rect x="30.2" y="176.6" width="3.6" height="3.6" fill="#d9b44a"/><rect x="38.2" y="176.6" width="3.6" height="3.6" fill="#d9b44a"/><rect x="46.2" y="176.6" width="3.6" height="3.6" fill="#d9b44a"/>
  ${silk(32, 173, 'CLK', 3, 'middle', '#f4f4f4')}${silk(40, 173, 'GND', 3, 'middle', '#f4f4f4')}${silk(48, 173, 'DIO', 3, 'middle', '#f4f4f4')}
  ${pads(PICO_LEFT_PINS, LEFT_X, 'start')}
  ${pads(PICO_RIGHT_PINS, RIGHT_X, 'end')}
</svg>`;
  }
}

if (!customElements.get('sim-pi-pico')) customElements.define('sim-pi-pico', PiPicoElement);
