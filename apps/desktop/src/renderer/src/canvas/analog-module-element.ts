/** Soil moisture / rain sensor with its comparator board (wokwi has no element for them); `kind` picks the probe. */
import { BoardElement, defineOnce, hole, ic, infoBox, led, passive, pcb, row, silk } from './module-art';

const CONTROL_H = 82;
const PROBE_TOP: Record<string, number> = { soil: 86, rain: 68 };

class AnalogModuleElement extends BoardElement {
  get kindName(): string {
    return this.val('kind', 'soil');
  }

  protected get size() {
    return { w: 60, h: PROBE_TOP[this.kindName] + CONTROL_H };
  }

  protected get pins() {
    return row(['AO', 'DO', 'GND', 'VCC'], 12, 12, this.size.h - 8);
  }

  set kind(value: string) {
    this.put('kind', value in PROBE_TOP ? value : 'soil');
  }

  set ledPower(value: boolean) {
    this.put('ledPower', !!value);
  }

  set ledDo(value: boolean) {
    this.put('ledDo', !!value);
  }

  private probe(): string {
    if (this.kindName === 'rain') {
      const combs = Array.from({ length: 9 }, (_, i) => {
        const y = 8 + i * 4.8;
        return `<path d="M${i % 2 ? 8 : 12}.5 ${y}H${i % 2 ? 51 : 48}" stroke="#cfd3d6" stroke-width="2" stroke-linecap="round"/>`;
      }).join('');
      return `<rect x="4" y="2" width="52" height="52" rx="3" fill="#1d2126" stroke="#000"/>${combs}<rect x="22" y="55" width="16" height="6" fill="#e8e4d8" stroke="#8d8a80" stroke-width=".5"/>`;
    }
    const zig = 'M20 14H40V22H20V30H40V38H20V46H40V54H20V62H40';
    return `<path d="M10 6L30 0L50 6V72H10Z" fill="#1a1d21" stroke="#000"/><path d="${zig}" fill="none" stroke="#d9b44a" stroke-width="3" stroke-linejoin="round"/><rect x="22" y="72" width="16" height="6" fill="#e8e4d8" stroke="#8d8a80" stroke-width=".5"/>`;
  }

  protected body(): string {
    const top = PROBE_TOP[this.kindName];
    const { w } = this.size;
    const title = this.kindName === 'rain' ? 'RAIN' : 'SOIL';
    return `${this.probe()}
  <path d="M26 ${top - 12}C26 ${top - 4} 22 ${top - 6} 22 ${top + 2}M34 ${top - 12}C34 ${top - 4} 38 ${top - 6} 38 ${top + 2}" fill="none" stroke="#c0392b" stroke-width="1.4"/>
  <g transform="translate(0 ${top})">${pcb(w, CONTROL_H - 2, '#1a56b0')}${hole(5, 5)}${hole(55, 5)}
  ${ic(10, 10, 14, 8, 'LM393', 2.6)}
  <rect x="32" y="8" width="16" height="14" rx="1.5" fill="#2a5fb8" stroke="#16356a"/><circle cx="40" cy="15" r="4.5" fill="#c9a24a" stroke="#7a5f1c" stroke-width=".5"/><line x1="37" y1="15" x2="43" y2="15" stroke="#4a3a10" stroke-width="1.2"/>
  ${passive(10, 22, 'r')}${passive(16, 22, 'c')}${passive(22, 22, 'r')}
  ${led(12, 32, '#ff3030', this.val('ledPower', false))}${silk(18, 33.5, 'PWR', 4)}${led(12, 40, '#ff3030', this.val('ledDo', false))}${silk(18, 41.5, 'DO', 4)}
  ${silk(30, 36, title, 5.5, 'font-weight="bold"')}</g>
  ${infoBox(2, top + 46, 56, this.lines)}`;
  }
}

defineOnce('sim-analog-module', AnalogModuleElement);
