export const PICO_VCC = 3.3;
export const PICO_GPIO_COUNT = 29;
/** On-board LED (not on the header). */
export const PICO_LED_GPIO = 25;

export interface PicoPowerPin {
  name: string;
  /** null = not driven by the board. */
  voltage: number | null;
  resistance?: number;
}

/** Pin names match the header layout drawn by the desktop app (`pi-pico-element.ts`). */
export const PICO_POWER_PINS: PicoPowerPin[] = [
  { name: 'VBUS', voltage: 5 },
  { name: 'VSYS', voltage: 5 },
  { name: '3V3', voltage: 3.3, resistance: 0.5 },
  { name: '3V3_EN', voltage: null },
  { name: 'ADC_VREF', voltage: null },
  { name: 'RUN', voltage: null },
  { name: 'AGND', voltage: 0 },
  ...Array.from({ length: 7 }, (_, i) => ({ name: `GND.${i + 1}`, voltage: 0 })),
];

export const gpioName = (index: number): string => `GP${index}`;

/** Header pins in drawing order: left column top to bottom, then right column top to bottom. */
export const PICO_LEFT_PINS = [
  'GP0', 'GP1', 'GND.1', 'GP2', 'GP3', 'GP4', 'GP5', 'GND.2', 'GP6', 'GP7',
  'GP8', 'GP9', 'GND.3', 'GP10', 'GP11', 'GP12', 'GP13', 'GND.4', 'GP14', 'GP15',
];
export const PICO_RIGHT_PINS = [
  'VBUS', 'VSYS', 'GND.5', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26',
  'RUN', 'GP22', 'GND.6', 'GP21', 'GP20', 'GP19', 'GP18', 'GND.7', 'GP17', 'GP16',
];

/** GPIO function-select values (FUNCSEL) for the peripherals this board bridges to the circuit. */
export const FUNC_SPI = 1;
export const FUNC_UART = 2;
export const FUNC_I2C = 3;

/**
 * The RP2040 pin muxing is regular: the peripheral instance and the role follow from the GPIO number alone,
 * so the bridges find the wired pins by looking at which GPIOs the firmware switched to a function.
 */
export const spiInstance = (gpio: number): number => (gpio >> 3) & 1;
/** 0 = RX (MISO), 1 = CSn, 2 = SCK, 3 = TX (MOSI). */
export const spiRole = (gpio: number): number => gpio & 3;
export const i2cInstance = (gpio: number): number => (gpio >> 1) & 1;
/** 0 = SDA, 1 = SCL. */
export const i2cRole = (gpio: number): number => gpio & 1;
export const uartInstance = (gpio: number): number => (((gpio >> 2) + 1) >> 1) & 1;
/** 0 = TX, 1 = RX, 2 = CTS, 3 = RTS. */
export const uartRole = (gpio: number): number => gpio & 3;
