/** nRF24L01+ module drawing (wokwi has no element for it); exposes `pinInfo` like wokwi parts. */
import { BoardElement, defineOnce, hole, ic, infoBox, meander, passive, pcb, row, silk } from './module-art';

// Real 2x4 header: pins 1/3/5/7 on one row, 2/4/6/8 on the other.
const LOWER = ['GND', 'CE', 'SCK', 'MISO'];
const UPPER = ['VCC', 'CSN', 'MOSI', 'IRQ'];

class Nrf24Element extends BoardElement {
  protected readonly size = { w: 72, h: 150 };
  protected readonly pins = [...row(UPPER, 12, 16, 108), ...row(LOWER, 12, 16, 120, { down: true })];

  set irqActive(value: boolean) {
    this.put('irq', !!value);
  }

  protected hotPins(): string[] {
    return this.val('irq', false) ? ['IRQ'] : [];
  }

  protected body(): string {
    return `${pcb(72, 128, '#256b3a')}${hole(6, 6)}${hole(66, 6)}
  ${meander(8, 12, 48, 5, 4)}<rect x="56" y="10" width="4" height="2" fill="#d9b44a"/>
  ${ic(14, 38, 16, 16, 'nRF24L01+', 2.8)}<rect x="40" y="40" width="12" height="5" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".4"/>
  ${passive(36, 50, 'c')}${passive(42, 50, 'r')}${passive(48, 50, 'c')}${passive(54, 40, 'c', true)}
  ${silk(8, 33, 'NRF24L01+', 5.5, 'font-weight="bold"')}
  ${infoBox(4, 58, 64, this.lines)}`;
  }
}

defineOnce('sim-nrf24l01', Nrf24Element);
