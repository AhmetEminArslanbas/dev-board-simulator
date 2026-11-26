/** Drawings of the sensor, radio, servo and driver modules that wokwi has no element for; pin names match packages/parts. */
import { BoardElement, defineOnce, hole, ic, infoBox, led, passive, pcb, row, shield, silk, smd, terminal } from './module-art';
import type { PinSpec } from './module-art';

const TEXT = 'font-family="Arial,Helvetica,sans-serif"';

const centered = (x: number, y: number, text: string, size: number, fill: string, extra = ''): string =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" ${TEXT} ${extra}>${text}</text>`;

class Dht11Element extends BoardElement {
  protected readonly size = { w: 54, h: 100 };
  protected readonly pins = row(['VCC', 'SDA', 'NC', 'GND'], 9, 12, 92);

  protected body(): string {
    const slots = Array.from({ length: 6 }, (_, i) => `<rect x="${12 + i * 5.2}" y="9" width="2.6" height="22" rx="1.2" fill="#1a5a8e"/>`).join('');
    return `<rect x="2" y="2" width="50" height="50" rx="3" fill="#2f86c9" stroke="#1a5a8e"/>${slots}
  ${centered(27, 44, 'DHT11', 7, '#f4f8fb', 'font-weight="bold"')}
  ${infoBox(3, 56, 48, this.lines)}`;
  }
}

const GY271_PINS = row(['VCC', 'GND', 'SCL', 'SDA', 'DRDY'], 12, 12, 88);

class Hmc5883lElement extends BoardElement {
  protected readonly size = { w: 72, h: 96 };
  protected readonly pins = GY271_PINS;

  protected body(): string {
    return `${pcb(72, 94, '#1d4fb2')}${hole(6, 6)}${hole(66, 6)}
  ${ic(28, 12, 10, 10, '', 2.6)}${smd(46, 13, 6, 4)}${passive(14, 12, 'c')}${passive(14, 18, 'r')}${passive(46, 20, 'c')}${passive(52, 20, 'r')}
  ${silk(8, 33, 'GY-271', 8, 'font-weight="bold"')}${silk(8, 41, 'HMC5883L', 4.6)}
  ${infoBox(5, 45, 62, this.lines)}`;
  }
}

const GY291_PINS = row(['GND', 'VCC', 'CS', 'INT1', 'INT2', 'SDO', 'SDA', 'SCL'], 12, 12, 88);

class Adxl345Element extends BoardElement {
  protected readonly size = { w: 108, h: 96 };
  protected readonly pins = GY291_PINS;

  protected body(): string {
    return `${pcb(108, 94, '#1e5bb8')}${hole(6, 6)}${hole(102, 6)}
  ${ic(20, 14, 16, 8, 'ADXL345', 2.6)}${smd(50, 14, 5, 5)}${passive(60, 14, 'c')}${passive(66, 14, 'r')}${passive(60, 20, 'r')}
  ${led(88, 17, '#ff3030', this.isPowered)}
  ${silk(10, 36, 'GY-291', 8, 'font-weight="bold"')}${silk(10, 43, 'ADXL345 3-axis', 4.5)}
  ${infoBox(5, 48, 98, this.lines)}`;
  }
}

const ITG_PINS = row(['VCC', 'GND', 'SCL', 'SDA', 'AD0', 'INT', 'CLKIN'], 12, 12, 88);

class Itg3200Element extends BoardElement {
  protected readonly size = { w: 96, h: 96 };
  protected readonly pins = ITG_PINS;

  protected body(): string {
    return `${pcb(96, 94, '#24418f')}${hole(6, 6)}${hole(90, 6)}
  ${ic(24, 14, 8, 8, '', 2.4)}${smd(44, 14, 5, 5)}${passive(54, 14, 'c')}${passive(60, 14, 'r')}${passive(54, 20, 'r')}
  ${led(76, 17, '#ff3030', this.isPowered)}
  ${silk(10, 36, 'ITG3200', 8, 'font-weight="bold"')}${silk(10, 43, '3-axis gyro  I2C', 4.5)}
  ${infoBox(5, 48, 86, this.lines)}`;
  }
}

const TCS_PINS = row(['VIN', '3V3', 'GND', 'SCL', 'SDA', 'INT', 'LED'], 12, 12, 88);

class Tcs34725Element extends BoardElement {
  protected readonly size = { w: 96, h: 96 };
  protected readonly pins = TCS_PINS;

  protected body(): string {
    const cells = [
      [42, 28, '#c8302c'],
      [49, 28, '#3a9a3a'],
      [42, 35, '#2f46c4'],
      [49, 35, '#e4e4e4'],
    ]
      .map(([x, y, c]) => `<rect x="${x}" y="${y}" width="5.5" height="5.5" fill="${c}"/>`)
      .join('');
    return `${pcb(96, 94, '#1c2026')}${hole(6, 6)}${hole(90, 6)}
  ${silk(12, 14, 'TCS34725', 7.5, 'font-weight="bold"')}${silk(12, 21, 'RGB color sensor', 4.5)}
  ${ic(70, 10, 8, 6, '', 2)}${passive(80, 10, 'c')}${passive(80, 15, 'r')}
  <rect x="38" y="24" width="24" height="20" rx="1.5" fill="#d9d3c4" stroke="#7f7a6c" stroke-width=".6"/>${cells}
  ${led(24, 34, '#fff6dc', true)}${led(76, 34, '#fff6dc', true)}
  ${infoBox(5, 50, 86, this.lines)}`;
  }
}

const MCP_PINS = row(['VCC', 'GND', 'SCL', 'SDA', 'A0', 'VOUT'], 12, 12, 88);

class Mcp4725Element extends BoardElement {
  protected readonly size = { w: 84, h: 96 };
  protected readonly pins = MCP_PINS;

  protected body(): string {
    return `${pcb(84, 94, '#4b3fa8')}${hole(6, 6)}${hole(78, 6)}
  ${ic(22, 12, 14, 8, 'MCP4725', 2.4)}${passive(42, 12, 'c')}${passive(48, 12, 'r')}${passive(54, 12, 'r')}${passive(42, 18, 'r')}
  ${silk(8, 33, 'MCP4725', 8, 'font-weight="bold"')}${silk(8, 40, '12-bit DAC  I2C', 4.5)}
  ${infoBox(5, 45, 74, this.lines)}`;
  }
}

const GY63_PINS = row(['VCC', 'GND', 'SCL', 'SDA', 'CSB', 'SDO', 'PS'], 12, 12, 88);

class Ms5611Element extends BoardElement {
  protected readonly size = { w: 96, h: 96 };
  protected readonly pins = GY63_PINS;

  protected body(): string {
    return `${pcb(96, 94, '#1e56b3')}${hole(6, 6)}${hole(90, 6)}
  <rect x="12" y="11" width="16" height="13" rx="1.6" fill="url(#metal)" stroke="#6b747d" stroke-width=".7"/><circle cx="20" cy="17.5" r="1.7" fill="#2b323a"/>
  ${ic(42, 14, 8, 6, '', 2)}${passive(54, 13, 'c')}${passive(54, 19, 'r')}${led(76, 17, '#ff3030', this.isPowered)}
  ${silk(10, 37, 'GY-63', 8, 'font-weight="bold"')}${silk(10, 44, 'MS5611 barometer', 4.5)}
  ${infoBox(5, 49, 86, this.lines)}`;
  }
}

const MS5837_PINS = row(['VCC', 'GND', 'SCL', 'SDA'], 14, 12, 84, { down: true });
const WIRE_COLORS = ['#d32f2f', '#161616', '#2e9d4a', '#f2f2f2'];

class Ms5837Element extends BoardElement {
  protected readonly size = { w: 64, h: 128 };
  protected readonly pins = MS5837_PINS;

  protected body(): string {
    const wires = MS5837_PINS.map(
      (p, i) => `<path d="M${25 + i * 4.7} 58 C${25 + i * 4.7} 72 ${p.x} 68 ${p.x} 80" fill="none" stroke="${WIRE_COLORS[i]}" stroke-width="2.2" stroke-linecap="round"/>`,
    ).join('');
    return `${wires}
  <rect x="14" y="6" width="36" height="40" rx="5" fill="url(#metalV)" stroke="#5c646c" stroke-width=".8"/>
  <circle cx="32" cy="19" r="10" fill="#b9d2dc" stroke="#6b747d" stroke-width=".8"/><circle cx="32" cy="19" r="6.5" fill="#dff0f5" opacity=".75"/>
  ${centered(32, 40, 'MS5837', 4.8, '#2b323a', 'font-weight="bold"')}
  <rect x="18" y="46" width="28" height="12" rx="2" fill="#15181b" stroke="#000"/>
  ${infoBox(3, 105, 58, this.lines)}`;
  }
}

const LUNA_PINS = row(['VCC', 'GND', 'SCL', 'SDA', 'CFG'], 30, 12, 96);

class TfLunaElement extends BoardElement {
  protected readonly size = { w: 120, h: 104 };
  protected readonly pins = LUNA_PINS;

  protected body(): string {
    const lens = (cx: number) =>
      `<circle cx="${cx}" cy="26" r="13" fill="#0b0c0e" stroke="#2c3036" stroke-width="1.2"/><circle cx="${cx}" cy="26" r="9" fill="#1b2a3a"/><circle cx="${cx - 3}" cy="23" r="2.4" fill="#6f8fb0" opacity=".7"/>`;
    return `<rect x="4" y="4" width="112" height="44" rx="6" fill="#16181b" stroke="#000"/>
  ${lens(32)}${lens(88)}
  ${centered(60, 24, 'TF-Luna', 6, '#d8dce0', 'font-weight="bold"')}${centered(60, 32, 'LiDAR', 4, '#8d9299')}
  ${infoBox(4, 52, 112, this.lines)}`;
  }
}

const QTR_PINS = row(['1', '2', '3', '4', '5', '6', '7', '8', 'LEDON', 'GND', 'VCC'], 12, 12, 92);
const QTR_SENSORS = 8;

const qtrBoard = (title: string, color: string) =>
  class extends BoardElement {
    protected readonly size = { w: 144, h: 100 };
    protected readonly pins = QTR_PINS;

    set reflectance(values: number[]) {
      this.put('reflectance', values);
    }

    set emitters(on: boolean) {
      this.put('emitters', !!on);
    }

    protected body(): string {
      const reflectance = this.val<number[]>('reflectance', Array(QTR_SENSORS).fill(1));
      const emitting = this.val('emitters', false);
      const pairs = Array.from({ length: QTR_SENSORS }, (_, i) => {
        const cx = 14 + i * 16;
        const grey = Math.round(40 + (reflectance[i] ?? 1) * 200);
        const glow = emitting ? `<circle cx="${cx - 3.5}" cy="16" r="6" fill="#ff5a5a" filter="url(#glow)" opacity=".75"/>` : '';
        return `${glow}<circle cx="${cx - 3.5}" cy="16" r="3" fill="#bcd7e6" stroke="#6b7f8c" stroke-width=".5"/><rect x="${cx + 1}" y="12.5" width="5" height="7" rx=".8" fill="#222" stroke="#000" stroke-width=".4"/>
  <rect x="${cx - 6}" y="24" width="12" height="8" rx="1" fill="rgb(${grey},${grey},${grey})" stroke="#555" stroke-width=".5"/>`;
      }).join('');
      return `${pcb(144, 98, color)}${pairs}
  ${silk(8, 46, title, 8, 'font-weight="bold"')}${silk(8, 53, 'reflectance sensor array', 4.5)}
  ${infoBox(5, 56, 80, this.lines)}`;
    }
  };

const E32_PINS = row(['M0', 'M1', 'RXD', 'TXD', 'AUX', 'VCC', 'GND'], 12, 12, 138);

class E32Element extends BoardElement {
  protected readonly size = { w: 96, h: 146 };
  protected readonly pins = E32_PINS;

  protected body(): string {
    return `${pcb(96, 144, '#1f55a6')}${hole(6, 6)}${hole(90, 6)}
  <rect x="37" y="4" width="22" height="15" rx="2" fill="#d4b24a" stroke="#8a6d1a" stroke-width=".6"/><circle cx="48" cy="11.5" r="5" fill="#aab0b6"/><circle cx="48" cy="11.5" r="2" fill="#1c1c1c"/>
  ${shield(10, 26, 76, 48, ['E32-433T20D', 'EBYTE LoRa'], 6.5)}
  ${infoBox(5, 78, 86, this.lines)}`;
  }
}

const SBUS_PINS = row(['VCC', 'GND', 'SBUS'], 30, 12, 120);

class SbusReceiverElement extends BoardElement {
  protected readonly size = { w: 84, h: 128 };
  protected readonly pins = SBUS_PINS;

  protected body(): string {
    const antenna = (x0: number, x1: number) =>
      `<path d="M${x0} 30 L${x1} 5" stroke="#111" stroke-width="1.8" stroke-linecap="round"/><circle cx="${x1}" cy="5" r="1.7" fill="#cfd3d6"/>`;
    return `${antenna(22, 12)}${antenna(62, 72)}
  <rect x="8" y="28" width="68" height="38" rx="3" fill="#23272d" stroke="#0b0c0e"/>
  ${centered(36, 44, 'SBUS', 8, '#e8e8e8', 'font-weight="bold"')}${centered(36, 52, 'RECEIVER', 4.4, '#9aa3ad')}
  ${led(64, 38, '#33ff66', this.isPowered)}
  ${infoBox(5, 70, 74, this.lines)}`;
  }
}

const AX12_PINS = row(['VCC', 'GND', 'TX', 'RX'], 30, 12, 142);

class Ax12aElement extends BoardElement {
  protected readonly size = { w: 96, h: 150 };
  protected readonly pins = AX12_PINS;

  set angle(degrees: number) {
    this.put('angle', Math.round(degrees));
  }

  protected body(): string {
    const pointer = this.val('angle', 150) - 150;
    return `${pcb(96, 148, '#363b42')}${hole(7, 7)}${hole(89, 7)}${hole(7, 61)}${hole(89, 61)}
  <circle cx="48" cy="34" r="22" fill="#23262a" stroke="#0e0f11"/><circle cx="48" cy="34" r="16" fill="#8d9299" stroke="#5c6269"/>
  <g transform="rotate(${pointer} 48 34)"><rect x="46" y="19" width="4" height="15" rx="1" fill="#e8e8e8" stroke="#555" stroke-width=".4"/></g>
  <circle cx="48" cy="34" r="3.5" fill="#3a3f46" stroke="#14161a"/>
  ${centered(48, 70, 'AX-12A', 8, '#f0f0f0', 'font-weight="bold"')}
  ${infoBox(5, 76, 86, this.lines)}`;
  }
}

const SHIELD_PINS: PinSpec[] = [
  ...row(['M1A', 'M1B', 'M2A', 'M2B'], 15, 14, 12, { down: true, style: 'none', labelY: 25 }),
  ...row(['M3A', 'M3B', 'M4A', 'M4B'], 137, 14, 12, { down: true, style: 'none', labelY: 25 }),
  ...row(['DIR_LATCH', 'DIR_CLK', 'DIR_SER', 'DIR_EN', 'PWM1', 'PWM2', 'PWM3', 'PWM4'], 12, 12, 142),
  ...row(['VIN', 'GND'], 157, 14, 120, { style: 'none', labelY: 109 }),
];

class MotorShieldElement extends BoardElement {
  protected readonly size = { w: 200, h: 150 };
  protected readonly pins = SHIELD_PINS;

  protected body(): string {
    return `${pcb(200, 148, '#1b1f27')}${hole(6, 75)}${hole(194, 75)}
  ${terminal(8, 4, 4, 14, 16)}${terminal(130, 4, 4, 14, 16)}${terminal(150, 112, 2, 14, 16)}
  ${silk(66, 32, 'L293D MOTOR SHIELD', 5.5, 'font-weight="bold"')}
  ${ic(24, 42, 44, 14, 'L293D', 4)}${ic(76, 42, 44, 14, 'L293D', 4)}${ic(128, 42, 30, 14, '74HC595', 3.2)}
  ${led(172, 62, '#ff3030', this.isPowered)}${silk(180, 64, 'VIN', 4)}
  ${infoBox(10, 66, 134, this.lines)}`;
  }
}

class BatteryElement extends BoardElement {
  protected readonly size = { w: 100, h: 100 };
  protected readonly pins: PinSpec[] = [
    { name: '+', x: 14, y: 84, down: true, style: 'none' },
    { name: '-', x: 86, y: 84, down: true, style: 'none' },
  ];

  protected body(): string {
    const cells = Array.from({ length: 4 }, (_, i) => {
      const x = 12 + i * 20;
      return `<rect x="${x + 5}" y="8" width="6" height="4" fill="#c0c4c8"/><rect x="${x}" y="11" width="16" height="42" rx="3" fill="#b8731f" stroke="#6b3f0c"/>${centered(x + 8, 22, '+', 8, '#fff3d6', 'font-weight="bold"')}`;
    }).join('');
    const lead = (x: number, color: string) =>
      `<path d="M${x} 58 V80" stroke="${color}" stroke-width="2.6" stroke-linecap="round"/><circle cx="${x}" cy="84" r="3.6" fill="#d9b44a" stroke="#8a6d1a"/>`;
    return `<rect x="6" y="6" width="88" height="52" rx="4" fill="#2a2d33" stroke="#0b0c0e"/>${cells}
  ${lead(14, '#d32f2f')}${lead(86, '#161616')}
  ${infoBox(22, 64, 56, this.lines)}`;
  }
}

defineOnce('sim-dht11', Dht11Element);
defineOnce('sim-hmc5883l', Hmc5883lElement);
defineOnce('sim-adxl345', Adxl345Element);
defineOnce('sim-itg3200', Itg3200Element);
defineOnce('sim-tcs34725', Tcs34725Element);
defineOnce('sim-mcp4725', Mcp4725Element);
defineOnce('sim-ms5611', Ms5611Element);
defineOnce('sim-ms5837', Ms5837Element);
defineOnce('sim-tf-luna', TfLunaElement);
defineOnce('sim-qtr-8rc', qtrBoard('QTR-8RC', '#1d1f23'));
defineOnce('sim-qtr-8a', qtrBoard('QTR-8A', '#1f6b3d'));
defineOnce('sim-e32', E32Element);
defineOnce('sim-sbus-receiver', SbusReceiverElement);
defineOnce('sim-ax12a', Ax12aElement);
defineOnce('sim-motor-shield', MotorShieldElement);
defineOnce('sim-battery', BatteryElement);
