import { t } from '@sim/core';
import type { Esp32Machine } from './host';

export const ESP32_VCC = 3.3;

export interface Esp32PinDef {
  name: string;
  /** GPIO number; absent for power and reset pins. */
  gpio?: number;
  /** Rail voltage the board drives onto this pin. */
  voltage?: number;
}

/** A strapping pin sampled at reset; `badLevel` is the level that changes the boot (true = HIGH). */
export interface StrapPin {
  gpio: number;
  badLevel: boolean;
  effect: string;
}

export interface Esp32Spec {
  type: string;
  machine: Esp32Machine;
  fqbn: string;
  pins: Esp32PinDef[];
  /** GPIOs without output driver or internal pulls. */
  inputOnly: number[];
  /** GPIOs wired to the SPI flash; driving them crashes the chip. */
  flashPins: number[];
  straps: StrapPin[];
}

const gnd = (n: number): Esp32PinDef => ({ name: `GND.${n}`, voltage: 0 });
const io = (name: string, gpio: number): Esp32PinDef => ({ name, gpio });

/** Pin names match wokwi-esp32-devkit-v1 (the element drawn by the app). */
export const ESP32_DEVKIT: Esp32Spec = {
  type: 'esp32-devkit',
  machine: 'esp32',
  fqbn: 'esp32:esp32:esp32',
  pins: [
    { name: 'VIN', voltage: 5 },
    { name: '3V3', voltage: ESP32_VCC },
    gnd(1),
    gnd(2),
    { name: 'EN' },
    io('VP', 36),
    io('VN', 39),
    io('D34', 34),
    io('D35', 35),
    io('D32', 32),
    io('D33', 33),
    io('D25', 25),
    io('D26', 26),
    io('D27', 27),
    io('D14', 14),
    io('D12', 12),
    io('D13', 13),
    io('D15', 15),
    io('D2', 2),
    io('D4', 4),
    io('RX2', 16),
    io('TX2', 17),
    io('D5', 5),
    io('D18', 18),
    io('D19', 19),
    io('D21', 21),
    io('RX0', 3),
    io('TX0', 1),
    io('D22', 22),
    io('D23', 23),
  ],
  inputOnly: [34, 35, 36, 37, 38, 39],
  flashPins: [6, 7, 8, 9, 10, 11],
  straps: [
    {
      gpio: 0,
      badLevel: false,
      get effect() {
        return t(
          'LOW ise çip programlama (indirme) moduna girer, sketch çalışmaz',
          'if LOW, the chip enters download (programming) mode and the sketch will not run',
        );
      },
    },
    {
      gpio: 2,
      badLevel: true,
      get effect() {
        return t(
          'GPIO0 ile birlikte indirme modunu etkiler; açılışta HIGH olmamalı',
          'affects download mode together with GPIO0; must not be HIGH at boot',
        );
      },
    },
    {
      gpio: 12,
      badLevel: true,
      get effect() {
        return t(
          'HIGH ise flash 1.8 V seçilir ve gerçek kart açılmaz',
          'if HIGH, 1.8 V flash voltage is selected and a real board will fail to boot',
        );
      },
    },
    {
      gpio: 15,
      badLevel: false,
      get effect() {
        return t('LOW ise açılış mesajları (boot log) susturulur', 'if LOW, boot log messages are silenced');
      },
    },
  ],
};

/** Header order of the ESP32-C3-DevKitM-1: left column top to bottom, then right column (drawn by `esp32c3-element.ts`). */
export const ESP32C3_LEFT_PINS = [
  'GND.1', '3V3.1', '3V3.2', 'GPIO2', 'GPIO3', 'GND.2', 'RST', 'GND.3', 'GPIO0', 'GPIO1', 'GPIO10', 'GND.4', '5V.1', '5V.2', 'GND.5',
];
export const ESP32C3_RIGHT_PINS = [
  'GND.6', 'TX', 'RX', 'GND.7', 'GPIO9', 'GPIO8', 'GND.8', 'GPIO7', 'GPIO6', 'GPIO5', 'GPIO4', 'GND.9', 'GPIO18', 'GPIO19', 'GND.10',
];

const C3_ALIASES: Record<string, number> = { TX: 21, RX: 20 };

const c3Pin = (name: string): Esp32PinDef => {
  if (name.startsWith('GND')) return { name, voltage: 0 };
  if (name.startsWith('3V3')) return { name, voltage: ESP32_VCC };
  if (name.startsWith('5V')) return { name, voltage: 5 };
  if (name === 'RST') return { name };
  return io(name, C3_ALIASES[name] ?? Number(name.replace('GPIO', '')));
};

export const ESP32C3_DEVKIT: Esp32Spec = {
  type: 'esp32-c3-devkit',
  machine: 'esp32c3',
  fqbn: 'esp32:esp32:esp32c3',
  pins: [...ESP32C3_LEFT_PINS, ...ESP32C3_RIGHT_PINS].map(c3Pin),
  inputOnly: [],
  flashPins: [12, 13, 14, 15, 16, 17],
  straps: [
    {
      gpio: 9,
      badLevel: false,
      get effect() {
        return t(
          'LOW ise çip programlama (indirme) moduna girer, sketch çalışmaz',
          'if LOW, the chip enters download (programming) mode and the sketch will not run',
        );
      },
    },
  ],
};

export const ESP32_BOARDS: Record<string, Esp32Spec> = {
  [ESP32_DEVKIT.type]: ESP32_DEVKIT,
  [ESP32C3_DEVKIT.type]: ESP32C3_DEVKIT,
};
