export type PortName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L';

export interface GpioPinSpec {
  name: string;
  port: PortName;
  bit: number;
  /** ADC channel when the pin doubles as an analog input. */
  adc?: number;
  pwm?: boolean;
}

export interface PowerPinSpec {
  name: string;
  /** null = not driven by the board (e.g. VIN, AREF). */
  voltage: number | null;
  resistance?: number;
}

export interface AvrBoardSpec {
  id: string;
  name: string;
  fqbn: string;
  mcu: 'atmega328p' | 'atmega2560';
  frequency: number;
  vcc: number;
  gpio: GpioPinSpec[];
  /** Analog-only inputs (Nano A6/A7). */
  analogOnly: { name: string; adc: number }[];
  power: PowerPinSpec[];
  /** Extra header pins that are only internally connected to another pin. */
  extraPins: string[];
  /** Board-internal connections, e.g. the SDA/SCL header duplicated on A4/A5. */
  internal: [string, string][];
  serial: { rx: string; tx: string };
  /** USART1, USART2, ... pins in order (Mega only). */
  extraSerials: { rx: string; tx: string }[];
  i2c: { sda: string; scl: string };
  spi: { mosi: string; miso: string; sck: string; ss: string };
  /** On-board LED ("L") pin. */
  builtinLed: string;
}

const atmega328Gpio = (): GpioPinSpec[] => {
  const pwm = new Set([3, 5, 6, 9, 10, 11]);
  const pins: GpioPinSpec[] = [];
  for (let d = 0; d <= 7; d++) pins.push({ name: String(d), port: 'D', bit: d, pwm: pwm.has(d) });
  for (let d = 8; d <= 13; d++) pins.push({ name: String(d), port: 'B', bit: d - 8, pwm: pwm.has(d) });
  for (let a = 0; a <= 5; a++) pins.push({ name: `A${a}`, port: 'C', bit: a, adc: a });
  return pins;
};

const atmega328Common = {
  mcu: 'atmega328p' as const,
  frequency: 16_000_000,
  vcc: 5,
  serial: { rx: '0', tx: '1' },
  extraSerials: [] as { rx: string; tx: string }[],
  i2c: { sda: 'A4', scl: 'A5' },
  spi: { mosi: '11', miso: '12', sck: '13', ss: '10' },
  builtinLed: '13',
};

export const ARDUINO_UNO: AvrBoardSpec = {
  ...atmega328Common,
  id: 'uno',
  name: 'Arduino Uno',
  fqbn: 'arduino:avr:uno',
  gpio: atmega328Gpio(),
  analogOnly: [],
  power: [
    { name: '5V', voltage: 5 },
    { name: '3.3V', voltage: 3.3, resistance: 0.5 },
    { name: 'IOREF', voltage: 5 },
    { name: 'GND.1', voltage: 0 },
    { name: 'GND.2', voltage: 0 },
    { name: 'GND.3', voltage: 0 },
    { name: 'VIN', voltage: null },
    { name: 'AREF', voltage: null },
    { name: 'RESET', voltage: null },
  ],
  extraPins: ['A4.2', 'A5.2'],
  internal: [
    ['A4', 'A4.2'],
    ['A5', 'A5.2'],
  ],
};

export const ARDUINO_NANO: AvrBoardSpec = {
  ...atmega328Common,
  id: 'nano',
  name: 'Arduino Nano',
  fqbn: 'arduino:avr:nano:cpu=atmega328',
  gpio: atmega328Gpio(),
  analogOnly: [
    { name: 'A6', adc: 6 },
    { name: 'A7', adc: 7 },
  ],
  power: [
    { name: '5V', voltage: 5 },
    { name: '3.3V', voltage: 3.3, resistance: 0.5 },
    { name: 'GND.1', voltage: 0 },
    { name: 'GND.2', voltage: 0 },
    { name: 'GND.3', voltage: 0 },
    { name: 'VIN', voltage: null },
    { name: 'AREF', voltage: null },
    { name: 'RESET', voltage: null },
  ],
  extraPins: ['11.2', '12.2', '13.2', '5V.2', 'RESET.2', 'RESET.3'],
  internal: [
    ['11', '11.2'],
    ['12', '12.2'],
    ['13', '13.2'],
    ['5V', '5V.2'],
    ['RESET', 'RESET.2'],
    ['RESET', 'RESET.3'],
  ],
};

const megaGpio = (): GpioPinSpec[] => {
  const digital: [PortName, number][] = [
    ['E', 0], ['E', 1], ['E', 4], ['E', 5], ['G', 5], ['E', 3], ['H', 3], ['H', 4], ['H', 5], ['H', 6],
    ['B', 4], ['B', 5], ['B', 6], ['B', 7], ['J', 1], ['J', 0], ['H', 1], ['H', 0], ['D', 3], ['D', 2], ['D', 1], ['D', 0],
  ];
  for (let b = 0; b < 8; b++) digital.push(['A', b]);
  for (let b = 7; b >= 0; b--) digital.push(['C', b]);
  digital.push(['D', 7], ['G', 2], ['G', 1], ['G', 0]);
  for (let b = 7; b >= 0; b--) digital.push(['L', b]);
  for (let b = 3; b >= 0; b--) digital.push(['B', b]);
  const pwm = new Set([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 44, 45, 46]);
  const pins: GpioPinSpec[] = digital.map(([port, bit], d) => ({ name: String(d), port, bit, pwm: pwm.has(d) }));
  for (let a = 0; a <= 7; a++) pins.push({ name: `A${a}`, port: 'F', bit: a, adc: a });
  for (let a = 8; a <= 15; a++) pins.push({ name: `A${a}`, port: 'K', bit: a - 8, adc: a });
  return pins;
};

export const ARDUINO_MEGA: AvrBoardSpec = {
  id: 'mega',
  name: 'Arduino Mega 2560',
  fqbn: 'arduino:avr:mega',
  mcu: 'atmega2560',
  frequency: 16_000_000,
  vcc: 5,
  gpio: megaGpio(),
  analogOnly: [],
  power: [
    { name: '5V', voltage: 5 },
    { name: '3.3V', voltage: 3.3, resistance: 0.5 },
    { name: 'IOREF', voltage: 5 },
    { name: 'GND.1', voltage: 0 },
    { name: 'GND.2', voltage: 0 },
    { name: 'GND.3', voltage: 0 },
    { name: 'GND.4', voltage: 0 },
    { name: 'GND.5', voltage: 0 },
    { name: 'VIN', voltage: null },
    { name: 'AREF', voltage: null },
    { name: 'RESET', voltage: null },
  ],
  extraPins: ['SDA', 'SCL', '5V.1', '5V.2'],
  internal: [
    ['20', 'SDA'],
    ['21', 'SCL'],
    ['5V', '5V.1'],
    ['5V', '5V.2'],
  ],
  serial: { rx: '0', tx: '1' },
  extraSerials: [
    { rx: '19', tx: '18' },
    { rx: '17', tx: '16' },
    { rx: '15', tx: '14' },
  ],
  i2c: { sda: '20', scl: '21' },
  spi: { mosi: '51', miso: '50', sck: '52', ss: '53' },
  builtinLed: '13',
};

export const AVR_BOARDS: Record<string, AvrBoardSpec> = {
  uno: ARDUINO_UNO,
  nano: ARDUINO_NANO,
  mega: ARDUINO_MEGA,
};
