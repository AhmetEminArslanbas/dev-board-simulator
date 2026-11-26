/** DS18B20 in a TO-92 package (wokwi has no element for it); exposes `pinInfo` like wokwi parts. */
import { BoardElement, defineOnce, row } from './module-art';

class Ds18b20Element extends BoardElement {
  protected readonly size = { w: 44, h: 96 };
  protected readonly pins = row(['GND', 'DQ', 'VCC'], 10, 12, 80, { style: 'none' });

  get temperature(): number {
    return this.val('temperature', 25);
  }

  set temperature(value: number) {
    this.put('temperature', value);
  }

  protected body(): string {
    const legs = this.pins.map((p) => `<rect x="${p.x - 1.5}" y="42" width="3" height="${p.y - 42}" fill="url(#metalV)"/>`).join('');
    return `${legs}
  <path d="M4 42V22A18 18 0 0 1 40 22V42Z" fill="#26282c" stroke="#000" stroke-width=".6"/>
  <path d="M9 42V22A13 13 0 0 1 20 9.5" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="2"/>
  <text x="22" y="24" font-size="5" fill="#ddd" text-anchor="middle" font-family="Arial,sans-serif">DS18B20</text>
  <text x="22" y="34" font-size="6" fill="#7fe07f" text-anchor="middle" font-family="Arial,sans-serif">${this.temperature.toFixed(1)}°C</text>`;
  }
}

defineOnce('sim-ds18b20', Ds18b20Element);
