/** ESP32-C3-DevKitM-1 drawing (wokwi-elements has no C3 board); exposes `pinInfo` like wokwi parts. */
import { ESP32C3_LEFT_PINS, ESP32C3_RIGHT_PINS } from '@sim/mcu-esp32/boards';

const W = 96;
const H = 190;
const PITCH = 9.6;
const TOP = 20;
const LEFT_X = 4.8; // rows are 0.9" apart, like the real board
const RIGHT_X = W - LEFT_X;

const pinY = (index: number): number => TOP + index * PITCH;

const FONT = 'font-family="Arial,Helvetica,sans-serif"';

const silk = (x: number, y: number, s: string, size: number, fill = '#f4f4f4', extra = ''): string =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" ${FONT} ${extra}>${s}</text>`;

const passive = (x: number, y: number): string =>
  `<rect x="${x}" y="${y}" width="4.4" height="2.4" fill="#2a2a2a"/><rect x="${x}" y="${y}" width="1" height="2.4" fill="#cfd3d6"/><rect x="${x + 3.4}" y="${y}" width="1" height="2.4" fill="#cfd3d6"/>`;

const button = (x: number, y: number, label: string): string =>
  `<rect x="${x}" y="${y}" width="14" height="10" rx="1" fill="#bfc3c7" stroke="#7d8388" stroke-width=".5"/><circle cx="${x + 7}" cy="${y + 5}" r="3" fill="#2a2d31" stroke="#555" stroke-width=".4"/>${silk(x + 7, y + 17, label, 3.6)}`;

const meander = (): string => {
  let d = 'M33 22';
  for (let i = 0; i < 6; i++) d += ` H${i % 2 === 0 ? 63 : 33} v3`;
  return `<path d="${d}" fill="none" stroke="#d9b44a" stroke-width="1.2" stroke-linejoin="round"/>`;
};

class Esp32C3Element extends HTMLElement {
  private readonly root = this.attachShadow({ mode: 'open' });

  readonly pinInfo = [
    ...ESP32C3_LEFT_PINS.map((name, i) => ({ name, x: LEFT_X, y: pinY(i), signals: [] })),
    ...ESP32C3_RIGHT_PINS.map((name, i) => ({ name, x: RIGHT_X, y: pinY(i), signals: [] })),
  ];

  connectedCallback(): void {
    this.render();
  }

  private render(): void {
    const pads = (names: string[], x: number, anchor: 'start' | 'end') =>
      names
        .map((n, i) => {
          const y = pinY(i);
          const gnd = n.startsWith('GND');
          const pad = gnd
            ? `<rect x="${x - 2.6}" y="${y - 2.6}" width="5.2" height="5.2" fill="#d9b44a"/>`
            : `<circle cx="${x}" cy="${y}" r="2.7" fill="#d9b44a"/>`;
          const textX = anchor === 'start' ? x + 5.4 : x - 5.4;
          return `${pad}<circle cx="${x}" cy="${y}" r="1.2" fill="#0c0e10"/><text x="${textX}" y="${y + 1.5}" font-size="4.2" fill="${gnd ? '#9aa0a6' : '#fff'}" text-anchor="${anchor}" ${FONT} font-weight="bold">${n.replace(/\.\d+$/, '')}</text>`;
        })
        .join('');
    this.root.innerHTML = `
<style>:host{display:inline-block;width:${W}px;height:${H}px}svg{display:block}</style>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f1f3f5"/><stop offset=".5" stop-color="#a9b1ba"/><stop offset="1" stop-color="#dfe3e7"/></linearGradient>
  </defs>
  <rect x="0.4" y="0.4" width="${W - 0.8}" height="186" rx="3.5" fill="#1b1c20" stroke="#050506" stroke-width=".6"/>
  ${meander()}
  <rect x="25" y="29" width="46" height="50" rx="1.2" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/>
  <rect x="26.5" y="30.5" width="43" height="47" rx=".8" fill="none" stroke="#fff" stroke-opacity=".45" stroke-width=".5"/>
  ${silk(48, 51, 'ESP32-C3-MINI-1', 5, '#2b323a', 'font-weight="bold"')}
  ${silk(48, 58, '4 MB flash', 3.6, '#4a525a')}
  ${silk(48, 104, 'ESP32-C3', 4.6, '#f4f4f4', 'font-weight="bold"')}${silk(48, 110, 'DevKitM-1', 4.6, '#f4f4f4', 'font-weight="bold"')}
  <rect x="38" y="119" width="20" height="20" rx=".8" fill="#16181b" stroke="#2c3036" stroke-width=".5"/>
  <circle cx="41.4" cy="122.4" r="1" fill="#555b62"/>${silk(48, 130, 'CP2102N', 3.4, '#aab2ba')}
  <rect x="62" y="122" width="7" height="12" rx=".8" fill="#26292d" stroke="#555" stroke-width=".4"/>
  ${passive(28, 120)}${passive(28, 124)}${passive(28, 128)}${passive(28, 132)}${passive(62, 138)}${passive(62, 142)}
  <rect x="40" y="148" width="6" height="6" fill="#e9e9e9" stroke="#9a9a9a" stroke-width=".4"/><circle cx="43" cy="151" r="1.6" fill="#9be59b"/>${silk(43, 159, 'RGB', 3.2)}
  <rect x="55" y="149" width="5" height="3" rx=".5" fill="#ff3030" stroke="#600" stroke-width=".3"/>${silk(57.5, 159, '5V', 3.2)}
  ${button(16, 160, 'BOOT')}${button(66, 160, 'RST')}
  <rect x="31" y="167" width="34" height="21" rx="1.5" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/>
  <path d="M35.5 188 H60.5 L59 181.5 H37 Z" fill="#0c0d0f"/><rect x="40" y="183.4" width="16" height="1.8" fill="#2b2f34"/>
  ${pads(ESP32C3_LEFT_PINS, LEFT_X, 'start')}
  ${pads(ESP32C3_RIGHT_PINS, RIGHT_X, 'end')}
</svg>`;
  }
}

if (!customElements.get('sim-esp32-c3')) customElements.define('sim-esp32-c3', Esp32C3Element);
