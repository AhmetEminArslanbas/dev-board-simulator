/**
 * Drawings of the Bluetooth, LoRa and 433 MHz modules and the virtual phones (wokwi has none of them). Every element
 * exposes `pinInfo` like wokwi parts, a few status `info` lines and, for Bluetooth, an LED blink pattern.
 */
import { t } from '@sim/core';
import { BoardElement, defineOnce, esc, ic, infoBox, hole, led, meander, passive, pcb, row, shield, silk, smd } from './module-art';
import type { LedMode } from './module-art';

export type LedPattern = Exclude<LedMode, 'pps'>;

abstract class BluetoothElement extends BoardElement {
  set led(value: LedPattern) {
    this.put('led', value);
  }

  protected get pattern(): LedMode {
    return this.val<LedMode>('led', 'off');
  }
}

class Hc05Element extends BluetoothElement {
  protected readonly size = { w: 112, h: 118 };
  protected readonly pins = row(['STATE', 'RXD', 'TXD', 'GND', 'VCC', 'EN'], 12, 17.5, 110);

  protected body(): string {
    return `${pcb(112, 116, '#1f58a8')}${hole(5, 5)}${hole(107, 5)}
  <rect x="6" y="4" width="68" height="50" rx="2" fill="#2c8a4e" stroke="#16452a"/>
  ${shield(10, 8, 44, 24, ['HC-05', 'Bluetooth'], 7)}${meander(58, 10, 12, 7, 3)}
  ${ic(14, 38, 12, 8, 'FLASH', 2.6)}${passive(32, 40, 'c')}${passive(38, 40, 'r')}<rect x="46" y="38" width="9" height="4" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".4"/>
  ${led(92, 12, '#ff3030', this.pattern)}${silk(86, 20, 'LED', 4)}
  <rect x="84" y="28" width="14" height="14" rx="2" fill="#2b2f35" stroke="#000"/><circle cx="91" cy="35" r="4.4" fill="#cfd3d6" stroke="#6b747d" stroke-width=".5"/>${silk(85, 49, 'KEY', 4.5)}
  ${infoBox(6, 60, 100, this.lines)}`;
  }
}

class Hc06Element extends BluetoothElement {
  protected readonly size = { w: 84, h: 112 };
  protected readonly pins = row(['RXD', 'TXD', 'GND', 'VCC'], 14, 18.7, 104);

  protected body(): string {
    return `${pcb(84, 110, '#1b4f9c')}${hole(5, 5)}${hole(79, 5)}
  <rect x="4" y="4" width="76" height="46" rx="2" fill="#2c8a4e" stroke="#16452a"/>
  ${shield(8, 8, 44, 24, ['HC-06', 'Bluetooth'], 7)}${meander(58, 8, 14, 6, 3)}
  ${ic(12, 37, 12, 8, 'FLASH', 2.6)}${led(66, 40, '#ff3030', this.pattern)}
  ${infoBox(4, 55, 76, this.lines)}`;
  }
}

const SX_PINS = row(['GND', '3.3V', 'RST', 'NSS', 'SCK', 'MOSI', 'MISO', 'DIO0', 'DIO1'], 12, 12, 122, { style: 'pad' });

class Sx1276Element extends BoardElement {
  protected readonly size = { w: 120, h: 128 };
  protected readonly pins = SX_PINS;

  set dio0(value: boolean) {
    this.put('dio0', !!value);
  }

  protected hotPins(): string[] {
    return this.val('dio0', false) ? ['DIO0'] : [];
  }

  protected body(): string {
    const coil = Array.from({ length: 10 }, (_, i) => `<ellipse cx="100" cy="${9 + i * 4}" rx="8" ry="2.1" fill="none" stroke="#d6b04a" stroke-width="1.3"/>`).join('');
    return `${pcb(120, 126, '#1b4a9c')}
  ${shield(8, 6, 66, 50, ['Ra-02', 'SX1276 LoRa', '433/868/915 MHz'], 9)}
  ${coil}<path d="M84 51Q94 54 100 46" fill="none" stroke="#111" stroke-width="1.5"/><rect x="80" y="48" width="9" height="9" rx="1" fill="#15181b" stroke="#000" stroke-width=".4"/><circle cx="84.5" cy="52.5" r="2.8" fill="#d9b44a"/><circle cx="84.5" cy="52.5" r="1.1" fill="#15181b"/>
  ${silk(94, 56, 'IPEX', 4)}
  ${infoBox(6, 64, 108, this.lines)}`;
  }
}

class Rf433TxElement extends BoardElement {
  protected readonly size = { w: 78, h: 100 };
  protected readonly pins = row(['DATA', 'VCC', 'GND'], 14, 18, 92);

  set transmitting(value: boolean) {
    this.put('transmitting', !!value);
  }

  protected body(): string {
    const on = this.val('transmitting', false);
    const waves = on ? [8, 12, 16].map((r) => `<path d="M${65 - r} 31a${r} ${r} 0 0 1 ${r * 2} 0" fill="none" stroke="#ffcc00" stroke-width="1.3" stroke-linecap="round"/>`).join('') : '';
    return `${pcb(78, 98, '#1d7a4c')}${hole(5, 5)}
  <rect x="9" y="8" width="18" height="10" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".6"/><text x="18" y="15" font-size="4.5" fill="#2b323a" text-anchor="middle" font-family="Arial,sans-serif">R433</text>
  ${smd(31, 10, 6, 4)}${passive(31, 16, 'r')}${passive(37, 16, 'c')}
  <circle cx="50" cy="16" r="9" fill="none" stroke="#c9772a" stroke-width="1.6"/><circle cx="50" cy="16" r="6" fill="none" stroke="#c9772a" stroke-width="1.6"/><circle cx="50" cy="16" r="3" fill="none" stroke="#c9772a" stroke-width="1.6"/>
  <rect x="60" y="34" width="10" height="4" fill="#d9b44a"/>${silk(56, 46, 'ANT', 4.5)}${waves}
  ${silk(9, 30, 'FS1000A', 5.5, 'font-weight="bold"')}${silk(9, 38, '433 MHz TX', 4.5)}
  ${infoBox(4, 52, 70, this.lines)}`;
  }
}

class Rf433RxElement extends BoardElement {
  protected readonly size = { w: 84, h: 96 };
  protected readonly pins = row(['VCC', 'DATA', 'GND'], 14, 22, 88);

  protected body(): string {
    return `${pcb(84, 94, '#1e5fae')}${hole(5, 5)}
  <circle cx="16" cy="16" r="7.5" fill="#2b6fd0" stroke="#16356a"/><line x1="11" y1="16" x2="21" y2="16" stroke="#c9a24a" stroke-width="1.6"/>
  <circle cx="40" cy="14" r="5.5" fill="#2b6fd0" stroke="#16356a"/><line x1="36" y1="14" x2="44" y2="14" stroke="#c9a24a" stroke-width="1.4"/>
  <rect x="56" y="9" width="14" height="7" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".6"/>
  ${ic(52, 22, 14, 9, 'LM358', 2.6)}${passive(10, 28, 'r')}${passive(16, 28, 'c')}${passive(22, 28, 'r')}
  <rect x="71" y="34" width="9" height="3.5" fill="#d9b44a"/>${silk(66, 44, 'ANT', 4.5)}
  ${silk(8, 41, 'XY-MK-5V', 5.5, 'font-weight="bold"')}${silk(8, 47, '433 MHz RX', 4)}
  ${infoBox(4, 50, 76, this.lines)}`;
  }
}

/** Virtual phone: no pins, shows the connection state and the last received lines. */
class PhoneElement extends BoardElement {
  protected readonly size = { w: 64, h: 112 };
  protected readonly pins = [];
  protected readonly heading: string = t('Telefon', 'Phone');
  protected readonly screen: string = '#0e2a1f';
  protected readonly accent: string = '#7fd4a3';

  protected body(): string {
    const text = this.lines
      .map((line, i) => `<text x="9" y="${21 + i * 7.5}" font-size="5.2" fill="${i === 0 ? this.accent : '#d8f5d8'}" font-family="Consolas,monospace">${esc(line)}</text>`)
      .join('');
    return `
  <rect x="2" y="2" width="60" height="108" rx="8" fill="#20242b" stroke="#0b0d10" stroke-width="2"/>
  <rect x="7" y="12" width="50" height="82" rx="2" fill="${this.screen}"/>
  <text x="32" y="8" font-size="4.5" fill="#9aa4b0" text-anchor="middle" font-family="Arial,sans-serif">${this.heading}</text>
  ${text}
  <circle cx="32" cy="102" r="4" fill="none" stroke="#4a515c"/>`;
  }
}

class BtPhoneElement extends PhoneElement {}

/** Virtual BLE phone: no pins, shows the link state and the last notifications. */
class BlePhoneElement extends PhoneElement {
  protected readonly heading = t('BLE telefon', 'BLE phone');
  protected readonly screen = '#0d2233';
  protected readonly accent = '#6cb8ff';
}

defineOnce('sim-hc05', Hc05Element);
defineOnce('sim-hc06', Hc06Element);
defineOnce('sim-sx1276', Sx1276Element);
defineOnce('sim-rf433-tx', Rf433TxElement);
defineOnce('sim-rf433-rx', Rf433RxElement);
defineOnce('sim-bt-phone', BtPhoneElement);
defineOnce('sim-ble-phone', BlePhoneElement);
