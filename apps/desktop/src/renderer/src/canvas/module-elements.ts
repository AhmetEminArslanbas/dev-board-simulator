/** Realistic breakout-board drawings for the modules wokwi has no element for; they expose `pinInfo` and an `info` text list. */
import { BoardElement, defineOnce, ic, infoBox, hole, led, passive, pcb, row, shield, silk, smd, terminal } from './module-art';
import type { PinSpec } from './module-art';

const BME_PINS: PinSpec[] = row(['VCC', 'GND', 'SCL', 'SDA', 'CSB', 'SDO'], 14, 12, 86);
BME_PINS[0].label = 'VIN';

const bmeBoard = (title: string, color: string) =>
  class extends BoardElement {
    protected readonly size = { w: 90, h: 94 };
    protected readonly pins = BME_PINS;

    protected body(): string {
      return `${pcb(90, 92, color)}${hole(6, 6)}${hole(84, 6)}
  <rect x="10" y="10" width="24" height="22" rx="1.5" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/>
  <circle cx="22" cy="21" r="1.7" fill="#2b323a"/><rect x="12" y="12" width="3" height="3" fill="#6b747d"/>
  ${ic(40, 25, 9, 6, '', 3)}${smd(54, 26, 6, 4, '#101010')}
  ${passive(66, 12, 'r')}${passive(72, 12, 'r')}${passive(78, 12, 'c')}${passive(66, 18, 'c')}${passive(72, 18, 'r')}
  ${silk(38, 17, title, 6, 'font-weight="bold"')}${silk(63, 30, 'I2C/SPI', 4)}
  ${infoBox(5, 38, 80, this.lines)}`;
    }
  };

const DS3231_PINS = row(['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND'], 12, 12, 96);

class Ds3231Element extends BoardElement {
  protected readonly size = { w: 124, h: 104 };
  protected readonly pins = DS3231_PINS;

  protected body(): string {
    return `${pcb(124, 102, '#173f8a')}${hole(5, 5)}
  ${ic(8, 10, 40, 15, 'DS3231SN', 4)}${ic(54, 12, 18, 11, '24C32', 3.6)}
  ${passive(8, 31, 'r')}${passive(14, 31, 'r')}${passive(20, 31, 'c')}${smd(28, 30, 6, 3, '#101010')}<rect x="29" y="30" width="1.2" height="3" fill="#cfd3d6"/>
  ${led(60, 37, '#ff3030', this.isPowered)}${silk(6, 43, 'DS3231 RTC', 5.5, 'font-weight="bold"')}
  <circle cx="98" cy="40" r="24" fill="#aeb4ba" stroke="#5c646c" stroke-width="1"/>
  <circle cx="98" cy="40" r="20" fill="url(#metal)" stroke="#8a929a"/>
  <rect x="86" y="13" width="24" height="5" rx="1" fill="#8a929a"/>
  <text x="98" y="38" font-size="6.5" fill="#2b323a" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif">CR2032</text>
  <text x="98" y="46" font-size="5" fill="#2b323a" text-anchor="middle" font-family="Arial,sans-serif">+ 3V</text>
  ${infoBox(4, 48, 64, this.lines)}`;
  }
}

const ADS_PINS = row(['VDD', 'GND', 'SCL', 'SDA', 'ADDR', 'ALRT', 'A0', 'A1', 'A2', 'A3'], 12, 12, 88);

class Ads1115Element extends BoardElement {
  protected readonly size = { w: 132, h: 96 };
  protected readonly pins = ADS_PINS;

  protected body(): string {
    return `${pcb(132, 94, '#0f6fb3')}${hole(6, 6)}${hole(126, 6)}
  ${silk(14, 19, 'ADS1115', 9, 'font-weight="bold"')}${silk(14, 28, '16-bit ADC  I2C', 5)}
  ${ic(94, 10, 14, 8, 'ADS1115', 2.8)}
  ${passive(94, 22, 'c')}${passive(100, 22, 'r')}${passive(106, 22, 'r')}${passive(112, 22, 'c')}${passive(94, 28, 'r')}${passive(100, 28, 'r')}
  ${infoBox(8, 36, 60, this.lines)}`;
  }
}

const A4988_TOP = ['VMOT', 'GND.1', '2B', '2A', '1A', '1B', 'VDD', 'GND.2'];
const A4988_BOTTOM = ['EN', 'MS1', 'MS2', 'MS3', 'RESET', 'SLEEP', 'STEP', 'DIR'];

class A4988Element extends BoardElement {
  protected readonly size = { w: 94, h: 132 };
  protected readonly pins = [...row(A4988_TOP, 12, 10, 8, { down: true }), ...row(A4988_BOTTOM, 12, 10, 124)];

  protected body(): string {
    const fins = Array.from({ length: 6 }, (_, i) => `<line x1="${37 + i * 4}" y1="38" x2="${37 + i * 4}" y2="60" stroke="#3a3d42" stroke-width="1"/>`).join('');
    return `${pcb(94, 130, '#a81d26')}
  <rect x="10" y="38" width="16" height="16" rx="1.5" fill="#2a5fb8" stroke="#16356a"/><circle cx="18" cy="46" r="5" fill="#c9a24a" stroke="#7a5f1c" stroke-width=".5"/><line x1="15" y1="46" x2="21" y2="46" stroke="#4a3a10" stroke-width="1.2"/>
  <rect x="34" y="36" width="26" height="26" rx="1" fill="#1a1a1d" stroke="#000"/>${fins}
  <text x="47" y="52" font-size="6.5" fill="#e8e8e8" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif">A4988</text>
  <circle cx="76" cy="48" r="8" fill="#23262a" stroke="#0e0f11"/><circle cx="76" cy="48" r="6" fill="#8d9299"/><path d="M70 48h12M76 42v12" stroke="#5c6269" stroke-width=".8"/><rect x="82" y="40" width="3" height="16" fill="#d8dce0" opacity=".85"/>
  ${silk(10, 36, 'VREF', 4)}
  ${infoBox(6, 70, 82, this.lines)}`;
  }
}

const L298_PINS: PinSpec[] = [
  ...row(['OUT1', 'OUT2'], 15, 14, 12, { down: true, style: 'none', labelY: 25 }),
  ...row(['OUT3', 'OUT4'], 115, 14, 12, { down: true, style: 'none', labelY: 25 }),
  ...row(['12V', 'GND', '5V'], 15, 14, 120, { style: 'none', labelY: 109 }),
  ...row(['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'], 82, 11.5, 126),
];

class L298nElement extends BoardElement {
  protected readonly size = { w: 150, h: 134 };
  protected readonly pins = L298_PINS;

  protected body(): string {
    const fins = Array.from({ length: 13 }, (_, i) => `<line x1="${51 + i * 4}" y1="11" x2="${51 + i * 4}" y2="53" stroke="#34373c" stroke-width="1.2"/>`).join('');
    const diodes = Array.from({ length: 8 }, (_, i) => `${smd(100 + (i % 4) * 8, 58 + Math.floor(i / 4) * 6, 6, 3, '#1c1c1c')}<rect x="${100 + (i % 4) * 8 + 4.5}" y="${58 + Math.floor(i / 4) * 6}" width="1" height="3" fill="#cfd3d6"/>`).join('');
    return `${pcb(150, 132, '#b3252d')}${hole(5, 66)}${hole(145, 66)}
  ${terminal(8, 4, 2, 14, 16)}${terminal(108, 4, 2, 14, 16)}${terminal(8, 112, 3, 14, 16)}
  <rect x="48" y="8" width="56" height="48" rx="1.5" fill="#1b1b1d" stroke="#000"/>${fins}
  <text x="76" y="36" font-size="10" fill="#f0f0f0" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif" stroke="#000" stroke-width=".6" style="paint-order:stroke">L298N</text>
  <rect x="12" y="46" width="12" height="9" fill="#1c1c1c"/><rect x="12" y="43" width="12" height="3" fill="#8d9299"/>
  <circle cx="34" cy="50" r="5.5" fill="#25272b"/><circle cx="34" cy="50" r="4" fill="#8d9299"/><circle cx="43" cy="50" r="5.5" fill="#25272b"/><circle cx="43" cy="50" r="4" fill="#8d9299"/>
  ${diodes}${led(62, 64, '#ff3030', this.val('ledPower', false))}${silk(68, 66, '+5V', 4.5)}
  ${silk(8, 66, 'L298N DRIVER', 5, 'font-weight="bold"')}
  ${infoBox(8, 72, 134, this.lines)}`;
  }

  set ledPower(value: boolean) {
    this.put('ledPower', !!value);
  }
}

const RC522_PINS = row(['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3.3V'], 12, 11, 116);

class Mfrc522Element extends BoardElement {
  protected readonly size = { w: 101, h: 124 };
  protected readonly pins = RC522_PINS;

  protected body(): string {
    return `${pcb(101, 122, '#1c4fa6')}${hole(5, 5)}${hole(96, 5)}
  ${ic(74, 8, 10, 10, 'RC522', 2.6)}<rect x="56" y="10" width="9" height="5" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".4"/>
  ${passive(66, 8, 'c')}${passive(66, 12, 'r')}${passive(66, 16, 'c')}${passive(88, 8, 'r')}${passive(88, 12, 'c')}
  ${silk(8, 16, 'RFID-RC522', 7.5, 'font-weight="bold"')}${silk(8, 25, '13.56 MHz', 4.5)}
  <rect x="8" y="32" width="85" height="58" rx="4" fill="none" stroke="#e4eaf7" stroke-width="1.5"/>
  <rect x="11.5" y="35.5" width="78" height="51" rx="3" fill="none" stroke="#e4eaf7" stroke-width="1.5"/>
  <rect x="15" y="39" width="71" height="44" rx="2" fill="none" stroke="#e4eaf7" stroke-width="1.5"/>
  ${infoBox(16, 46, 70, this.lines)}`;
  }
}

const GPS_PINS = row(['VCC', 'RX', 'TX', 'GND'], 30, 12, 124);

class Neo6mElement extends BoardElement {
  protected readonly size = { w: 96, h: 132 };
  protected readonly pins = GPS_PINS;

  set pps(value: boolean) {
    this.put('pps', !!value);
  }

  protected body(): string {
    return `${pcb(96, 130, '#1d55b8')}${hole(5, 5)}${hole(91, 5)}
  <rect x="24" y="6" width="48" height="44" rx="2" fill="#cdb87f" stroke="#7e6c3c"/><rect x="29" y="11" width="38" height="34" rx="1.5" fill="#b09c64" stroke="#8a7842" stroke-width=".6"/><circle cx="58" cy="22" r="1.6" fill="#1c1c1c"/>
  ${shield(8, 54, 28, 16, ['NEO-6M', 'u-blox'], 5.5)}${ic(42, 57, 9, 6, '24C32', 2.4)}
  <circle cx="64" cy="62" r="6" fill="#2a2a2a" stroke="#8d9299"/><text x="64" y="63.5" font-size="3.4" fill="#ccc" text-anchor="middle" font-family="Arial,sans-serif">3V</text>
  ${passive(42, 66, 'c')}${passive(48, 66, 'r')}
  ${led(83, 58, '#4aa8ff', this.val('pps', false) ? 'pps' : 'off')}${silk(78, 66, 'PPS', 4)}
  ${silk(8, 79, 'GY-GPS6MV2', 5.5, 'font-weight="bold"')}
  ${infoBox(5, 83, 86, this.lines)}`;
  }
}

const SD_PINS = row(['CS', 'SCK', 'MOSI', 'MISO', 'VCC', 'GND'], 14, 12, 96);

class SdCardElement extends BoardElement {
  protected readonly size = { w: 90, h: 104 };
  protected readonly pins = SD_PINS;

  protected body(): string {
    const contacts = Array.from({ length: 8 }, (_, i) => `<rect x="${17 + i * 3.4}" y="15" width="2.2" height="5" fill="#d9b44a"/>`).join('');
    return `${pcb(90, 102, '#15397a')}${hole(5, 40)}${hole(85, 40)}
  <rect x="8" y="2" width="54" height="34" rx="1.5" fill="url(#metalV)" stroke="#6b747d" stroke-width=".7"/>
  <rect x="12" y="10" width="46" height="22" rx="1" fill="#0d0f12"/><rect x="14" y="12" width="42" height="14" rx="1" fill="#26334f"/>${contacts}
  <text x="35" y="8" font-size="4.5" fill="#2b323a" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif">micro SD</text>
  ${ic(68, 8, 14, 8, '74LVC125', 2.4)}<rect x="68" y="22" width="14" height="9" fill="#1c1c1c"/><rect x="72" y="31" width="6" height="2" fill="#cfd3d6"/>
  ${passive(66, 36, 'c')}${passive(72, 36, 'r')}${passive(78, 36, 'c')}
  ${infoBox(5, 42, 80, this.lines)}`;
  }
}

const ESP_ROW1 = ['GND', 'GPIO2', 'GPIO0', 'RX'];
const ESP_ROW2 = ['TX', 'CH_PD', 'RST', 'VCC'];

class Esp01Element extends BoardElement {
  protected readonly size = { w: 76, h: 160 };
  protected readonly pins = [...row(ESP_ROW1, 16, 15, 122), ...row(ESP_ROW2, 16, 15, 134, { down: true })];

  protected body(): string {
    return `${pcb(76, 142, '#17479a')}
  ${'<path d="M8 8H64v4H12v4H64v4H12v4H64v4H12" fill="none" stroke="#d9b44a" stroke-width="1.1" stroke-linejoin="round"/>'}
  ${shield(8, 34, 46, 30, ['ESP8266', 'AI-THINKER'], 6)}
  ${ic(58, 36, 12, 16, '25Q', 2.8)}<rect x="58" y="57" width="9" height="4" rx="1" fill="url(#metal)" stroke="#6b747d" stroke-width=".4"/>
  ${led(14, 70, '#ff2a2a', this.isPowered)}${silk(24, 71.5, 'ESP-01', 5)}
  ${infoBox(2, 76, 72, this.lines)}`;
  }
}

defineOnce('sim-bmp280', bmeBoard('BMP280', '#2f5fb0'));
defineOnce('sim-bme280', bmeBoard('BME280', '#6b3fa0'));
defineOnce('sim-ds3231', Ds3231Element);
defineOnce('sim-ads1115', Ads1115Element);
defineOnce('sim-a4988', A4988Element);
defineOnce('sim-l298n', L298nElement);
defineOnce('sim-mfrc522', Mfrc522Element);
defineOnce('sim-neo6m', Neo6mElement);
defineOnce('sim-sd-card', SdCardElement);
defineOnce('sim-esp01', Esp01Element);
