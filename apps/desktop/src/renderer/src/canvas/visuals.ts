import { t } from '@sim/core';
import type { PartInputAction, PartState } from '@sim/core';
import type { PartDef } from '@sim/project';
import { fontA00 } from '@wokwi/elements';
import { buzzerAudio } from './buzzer-audio';
import './arduino-boards';
import './relay-element';
import './breadboard-element';
import './pi-pico-element';
import './esp32c3-element';
import './ds18b20-element';
import './nrf24-element';
import './wireless-elements';
import './module-elements';
import './analog-module-element';
import './display-elements';
import './motor-elements';
import './sensor-modules-2';

/** Loosely typed handle on a wokwi web component (they expose plain JS properties). */
export type ElementHandle = HTMLElement & Record<string, unknown>;

export type InputSender = (action: PartInputAction, value?: number, key?: string) => void;

export interface PropField {
  key: string;
  label: string;
  kind: 'select' | 'number' | 'checkbox' | 'range' | 'text';
  options?: { value: string; label: string }[];
  default: string | number | boolean;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** Slider moves logarithmically (wide ranges such as lux or radio distance). */
  log?: boolean;
  /** Can be changed while the simulation runs (sent to the part as a `set` input, no rebuild). A live `text` field is a send box (`text` input). */
  live?: boolean;
}

export type PaletteCategory = 'Kartlar' | 'Temel' | 'Giriş' | 'Sensör' | 'Çıkış' | 'Ekran' | 'Kablosuz';

export interface PartVisual {
  tag: string;
  label: string;
  category: PaletteCategory;
  /** Editable properties shown in the property panel. */
  fields?: PropField[];
  applyProps?(el: ElementHandle, props: Record<string, unknown>): void;
  applyState?(el: ElementHandle, state: PartState): void;
  /** Wires user interaction to simulation input; returns a cleanup function. */
  bindInput?(el: ElementHandle, send: InputSender): () => void;
}

/** Virtual WiFi, ESP-NOW and Bluetooth radio of the ESP32 boards (WiFi.h of the simulator); the signal applies to the first network. */
const ESP32_WIFI_FIELDS: PropField[] = [
  { key: 'wifiNetworks', label: t('Sanal WiFi ağları (ssid:parola;...)', 'Virtual WiFi networks (ssid:password;...)'), kind: 'text', default: 'HomeWiFi:12345678;GuestNet:' },
  { key: 'wifiRssi', label: t('WiFi sinyal gücü (ilk ağ; -100 = menzil dışı)', 'WiFi signal strength (first network; -100 = out of range)'), kind: 'range', default: -55, unit: 'dBm', min: -100, max: -30, step: 1, live: true },
  { key: 'internet', label: t('İnternete çıkış', 'Internet access'), kind: 'checkbox', default: true },
  { key: 'extraDistance', label: t('ESP-NOW / Bluetooth ek mesafe', 'ESP-NOW / Bluetooth extra distance'), kind: 'range', min: 0, max: 2000, step: 1, default: 0, unit: 'm', live: true, log: true },
];

const LED_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'white'];
const LED_COLOR_LABELS: Record<string, string> = {
  red: t('Kırmızı', 'Red'),
  orange: t('Turuncu', 'Orange'),
  yellow: t('Sarı', 'Yellow'),
  green: t('Yeşil', 'Green'),
  blue: t('Mavi', 'Blue'),
  white: t('Beyaz', 'White'),
};
const BUTTON_COLORS = ['red', 'green', 'blue', 'yellow', 'white', 'black'];

const boardVisual = (tag: string, label: string): PartVisual => ({
  tag,
  label,
  category: 'Kartlar',
  applyState: (el, s) => {
    el.ledPower = !!s.running;
    el.led13 = !!s.builtinLed;
    el.ledTX = !!s.txActive;
    el.ledRX = !!s.rxActive;
  },
  bindInput: (el, send) => {
    const press = () => send('press');
    const release = () => send('release');
    el.addEventListener('button-press', press);
    el.addEventListener('button-release', release);
    return () => {
      el.removeEventListener('button-press', press);
      el.removeEventListener('button-release', release);
    };
  },
});

/**
 * wokwi-lcd1602 draws characters from its `font` table (8 bytes per code, bit 0 = leftmost pixel). Codes 0-7 (mirrored
 * at 8-15) are user-defined, so we hand it a font copy whose first 16 glyphs come from CGRAM (bit 4 = leftmost there).
 */
const cgramFonts = new WeakMap<ElementHandle, string>();
const applyCgram = (el: ElementHandle, cgram: number[]): void => {
  const key = cgram.join(',');
  if (cgramFonts.get(el) === key) return;
  cgramFonts.set(el, key);
  const font = fontA00.slice();
  for (let i = 0; i < 8 * 8; i++) {
    let reversed = 0;
    for (let b = 0; b < 5; b++) if (cgram[i] & (1 << b)) reversed |= 1 << (4 - b);
    font[i] = reversed;
    font[64 + i] = reversed;
  }
  el.font = font;
};

const lcdVisual = (tag: string, label: string, cols: number, rows: number): PartVisual => ({
  tag,
  label,
  category: 'Ekran',
  fields: [
    {
      key: 'address',
      label: t('I2C adresi', 'I2C address'),
      kind: 'select',
      default: '0x27',
      options: [
        { value: '0x27', label: '0x27 (PCF8574T)' },
        { value: '0x3F', label: '0x3F (PCF8574AT)' },
      ],
    },
  ],
  applyProps: (el) => {
    el.pins = 'i2c';
  },
  applyState: (el, s) => {
    const chars = (s.characters as number[] | undefined) ?? [];
    el.characters = chars.length ? Uint8Array.from(chars) : new Uint8Array(cols * rows).fill(0x20);
    el.backlight = !!s.backlight;
    el.cursor = !!s.cursor;
    el.blink = !!s.blink;
    el.cursorX = Number(s.cursorX ?? 0);
    el.cursorY = Number(s.cursorY ?? 0);
    const cgram = s.cgram as number[] | undefined;
    if (cgram?.length === 64) applyCgram(el, cgram);
  },
});

/** Strip colours (flat RGB bytes in chain order) → wokwi `setPixel`; only pixels that changed since the last frame are touched. */
const stripFrames = new WeakMap<ElementHandle, Uint8Array>();
/** PWM duty → perceived brightness (the eye is ~logarithmic); inverse of the gamma 2.8 table NeoPixel libraries use. */
const perceived = (v: number): number => Math.pow(v / 255, 1 / 2.8);

const applyStrip = (el: ElementHandle, s: PartState, place: (index: number, rgb: { r: number; g: number; b: number }) => void): void => {
  const colors = s.colors as Uint8Array | undefined;
  if (!colors || !el.shadowRoot?.querySelector('.pixel')) return;
  const previous = stripFrames.get(el);
  if (previous && previous.length === colors.length && previous.every((v, i) => v === colors[i])) return;
  for (let i = 0; i < colors.length / 3; i++) {
    const o = i * 3;
    if (previous && previous[o] === colors[o] && previous[o + 1] === colors[o + 1] && previous[o + 2] === colors[o + 2]) continue;
    place(i, { r: perceived(colors[o]), g: perceived(colors[o + 1]), b: perceived(colors[o + 2]) });
  }
  stripFrames.set(el, colors.slice());
};

const numberField = (key: string, label: string, def: number, min: number, max: number): PropField => ({
  key,
  label,
  kind: 'number',
  default: def,
  min,
  max,
  step: 1,
});

/** Panel image (RGB565 as sent by the sim) → the element's canvas; the frame is cached so flag-only changes can redraw. */
interface TftFrame {
  pixels: Uint16Array;
  key: string;
}
const tftFrames = new WeakMap<ElementHandle, TftFrame>();
const drawTft = (el: ElementHandle, s: PartState): void => {
  const incoming = s.pixels as Uint16Array | undefined;
  let frame = tftFrames.get(el);
  if (incoming) {
    frame = { pixels: incoming, key: '' };
    tftFrames.set(el, frame);
  }
  const canvas = el.canvas as HTMLCanvasElement | null | undefined;
  const ctx = canvas?.getContext('2d');
  if (!frame || !canvas || !ctx) return;
  const on = !!s.on;
  const dim = s.backlight ? 1 : 0.12;
  const key = `${s.version}:${on}:${dim}:${!!s.inverted}:${!!s.bgr}`;
  if (frame.key === key) return;
  frame.key = key;
  const image = ctx.createImageData(240, 320);
  const out = image.data;
  const swap = !s.bgr;
  const flip = s.inverted ? 0xffff : 0;
  for (let i = 0; i < frame.pixels.length; i++) {
    const o = i * 4;
    out[o + 3] = 255;
    if (!on) continue;
    const c = frame.pixels[i] ^ flip;
    const r5 = (c >> 11) & 31;
    const g6 = (c >> 5) & 63;
    const b5 = c & 31;
    const [r, b] = swap ? [b5, r5] : [r5, b5];
    out[o] = (((r << 3) | (r >> 2)) * dim) | 0;
    out[o + 1] = (((g6 << 2) | (g6 >> 4)) * dim) | 0;
    out[o + 2] = (((b << 3) | (b >> 2)) * dim) | 0;
  }
  ctx.putImageData(image, 0, 0);
};

const parallelLcd: PartVisual = {
  ...lcdVisual('wokwi-lcd1602', t('LCD 16x2 (paralel)', 'LCD 16x2 (parallel)'), 16, 2),
  fields: [],
  applyProps: (el) => {
    el.pins = 'full';
  },
};

const addressField = (values: string[], fallback: string, label = t('I2C adresi', 'I2C address')): PropField => ({
  key: 'address',
  label,
  kind: 'select',
  default: fallback,
  options: values.map((v) => ({ value: v, label: v })),
});

const bmeFields = (humidity: boolean): PropField[] => [
  addressField(['0x76', '0x77'], '0x76', t('I2C adresi (SDO)', 'I2C address (SDO)')),
  { key: 'temperature', label: t('Sıcaklık', 'Temperature'), kind: 'range', min: -40, max: 85, step: 0.1, default: 24, unit: '°C', live: true },
  { key: 'pressure', label: t('Basınç', 'Pressure'), kind: 'range', min: 300, max: 1100, step: 0.1, default: 1013.25, unit: 'hPa', live: true },
  ...(humidity ? [{ key: 'humidity', label: t('Nem', 'Humidity'), kind: 'range', min: 0, max: 100, step: 0.1, default: 45, unit: '%', live: true } as PropField] : []),
];

const bmeVisual = (tag: string, label: string, humidity: boolean): PartVisual => ({
  tag,
  label,
  category: 'Sensör',
  fields: bmeFields(humidity),
  applyState: (el, s) => {
    el.info = s.powered
      ? [
          `${Number(s.temperature).toFixed(1)} C`,
          `${Number(s.pressure).toFixed(1)} hPa`,
          ...(s.hasHumidity ? [`${Number(s.humidity).toFixed(1)} %`] : []),
        ]
      : [t('besleme yok', 'no power')];
  },
});

const liveRange = (key: string, label: string, min: number, max: number, step: number, def: number, unit: string): PropField => ({
  key,
  label,
  kind: 'range',
  min,
  max,
  step,
  default: def,
  unit,
  live: true,
});

const qtrVisual = (tag: string, label: string): PartVisual => ({
  tag,
  label,
  category: 'Sensör',
  fields: Array.from({ length: 8 }, (_, i) => liveRange(`r${i + 1}`, t(`Sensör ${i + 1} yansıma (0 siyah, 1 beyaz)`, `Sensor ${i + 1} reflectance (0 black, 1 white)`), 0, 1, 0.01, 1, '')),
  applyState: (el, s) => {
    el.reflectance = s.reflectance;
    el.emitters = !!s.powered && !!s.emitters;
    el.info = s.powered ? [s.emitters ? t('IR LED acik', 'IR LED on') : t('IR LED kapali', 'IR LED off')] : [t('besleme yok', 'no power')];
  },
});

const oledFrames = new WeakMap<ElementHandle, string>();

const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/** Moves the servo horn toward the target over a few frames; the loop ends once it has settled. */
function easeServoAngle(el: any, target: number): void {
  el.dataset.servoTarget = String(target);
  if (el.dataset.servoAnim === '1') return;
  if (reducedMotion?.matches) {
    el.angle = target;
    return;
  }
  el.dataset.servoAnim = '1';
  const step = () => {
    const goal = Number(el.dataset.servoTarget);
    const cur = Number(el.angle) || 0;
    const diff = goal - cur;
    if (Math.abs(diff) < 0.5 || !el.isConnected) {
      el.angle = goal;
      el.dataset.servoAnim = '0';
      return;
    }
    el.angle = cur + diff * 0.25;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export const VISUALS: Record<string, PartVisual> = {
  ssd1306: {
    tag: 'wokwi-ssd1306',
    label: 'OLED SSD1306 128x64 (I2C)',
    category: 'Ekran',
    fields: [
      {
        key: 'address',
        label: t('I2C adresi', 'I2C address'),
        kind: 'select',
        default: '0x3C',
        options: [
          { value: '0x3C', label: '0x3C' },
          { value: '0x3D', label: '0x3D' },
        ],
      },
    ],
    applyState: (el, s) => {
      const pixels = s.pixels as Uint8Array | undefined;
      const image = el.imageData as ImageData | undefined;
      if (!pixels || !image) return;
      const level = Math.round(255 * (0.35 + (0.65 * Number(s.contrast ?? 0x7f)) / 255));
      const signature = `${level}:${pixels.join('')}`;
      if (oledFrames.get(el) === signature) return;
      oledFrames.set(el, signature);
      const data = image.data;
      for (let y = 0; y < 64; y++) {
        const base = (y >> 3) * 128;
        const bit = y & 7;
        for (let x = 0; x < 128; x++) {
          const v = (pixels[base + x] >> bit) & 1 ? level : 0;
          const o = (y * 128 + x) * 4;
          data[o] = v;
          data[o + 1] = v;
          data[o + 2] = v;
          data[o + 3] = 255;
        }
      }
      (el.redraw as (() => void) | undefined)?.call(el);
    },
  },
  neopixel: {
    tag: 'wokwi-neopixel',
    label: 'NeoPixel (WS2812B)',
    category: 'Temel',
    applyState: (el, s) => {
      const c = s.colors as Uint8Array | undefined;
      if (!c || c.length < 3) return;
      el.r = perceived(c[0]);
      el.g = perceived(c[1]);
      el.b = perceived(c[2]);
    },
  },
  'neopixel-ring': {
    tag: 'wokwi-led-ring',
    label: t('NeoPixel halka', 'NeoPixel ring'),
    category: 'Temel',
    fields: [numberField('pixels', t('LED sayısı', 'LED count'), 16, 1, 256)],
    applyProps: (el, p) => {
      el.pixels = Number(p.pixels ?? 16);
    },
    applyState: (el, s) => applyStrip(el, s, (i, rgb) => (el.setPixel as (n: number, c: object) => void)(i, rgb)),
  },
  'neopixel-matrix': {
    tag: 'wokwi-neopixel-matrix',
    label: t('NeoPixel matris / şerit', 'NeoPixel matrix / strip'),
    category: 'Temel',
    fields: [
      numberField('rows', t('Satır', 'Rows'), 8, 1, 32),
      numberField('cols', t('Sütun', 'Columns'), 8, 1, 32),
      {
        key: 'layout',
        label: t('Düzen', 'Layout'),
        kind: 'select',
        default: 'rows',
        options: [
          { value: 'rows', label: t('Satır satır', 'Row by row') },
          { value: 'serpentine', label: t('Zikzak (yılan)', 'Serpentine (zigzag)') },
        ],
      },
    ],
    applyProps: (el, p) => {
      el.rows = Number(p.rows ?? 8);
      el.cols = Number(p.cols ?? 8);
    },
    applyState: (el, s) => {
      const cols = Number(s.cols ?? 1);
      const serpentine = s.layout === 'serpentine';
      applyStrip(el, s, (i, rgb) => {
        const row = Math.floor(i / cols);
        const col = serpentine && row % 2 === 1 ? cols - 1 - (i % cols) : i % cols;
        (el.setPixel as (r: number, c: number, rgb: object) => void)(row, col, rgb);
      });
    },
  },
  max7219: {
    tag: 'sim-max7219',
    label: t('MAX7219 8x8 matris', 'MAX7219 8x8 matrix'),
    category: 'Ekran',
    fields: [
      {
        key: 'chain',
        label: t('Zincir (modül)', 'Chain (modules)'),
        kind: 'select',
        default: '1',
        options: ['1', '2', '3', '4'].map((n) => ({ value: n, label: n })),
      },
    ],
    applyProps: (el, p) => {
      el.chain = Number(p.chain ?? 1);
    },
    applyState: (el, s) => {
      el.rows = (s.rows as number[] | undefined) ?? [];
      el.intensity = (s.intensity as number[] | undefined) ?? [];
    },
  },
  tm1637: {
    tag: 'sim-tm1637',
    label: t('TM1637 4 haneli ekran', 'TM1637 4-digit display'),
    category: 'Ekran',
    applyState: (el, s) => {
      el.segments = (s.segments as number[] | undefined) ?? [0, 0, 0, 0];
      el.brightness = Number(s.brightness ?? 7);
      el.on = !!s.on;
    },
  },
  ili9341: {
    tag: 'wokwi-ili9341',
    label: 'TFT ILI9341 2.8" (SPI)',
    category: 'Ekran',
    applyState: drawTft,
  },
  lcd1602: parallelLcd,
  'lcd1602-i2c': lcdVisual('wokwi-lcd1602', 'LCD 16x2 (I2C)', 16, 2),
  'lcd2004-i2c': lcdVisual('wokwi-lcd2004', 'LCD 20x4 (I2C)', 20, 4),
  'arduino-uno': boardVisual('sim-arduino-uno', 'Arduino Uno'),
  'arduino-nano': boardVisual('sim-arduino-nano', 'Arduino Nano'),
  'arduino-mega': boardVisual('sim-arduino-mega', 'Arduino Mega 2560'),
  'esp32-devkit': {
    tag: 'wokwi-esp32-devkit-v1',
    label: 'ESP32 DevKit V1',
    category: 'Kartlar',
    fields: ESP32_WIFI_FIELDS,
    applyProps: (el) => {
      el.ledPower = true;
    },
  },
  'esp32-c3-devkit': {
    tag: 'sim-esp32-c3',
    label: 'ESP32-C3 DevKitM-1',
    category: 'Kartlar',
    fields: ESP32_WIFI_FIELDS,
  },
  'pi-pico': {
    tag: 'sim-pi-pico',
    label: 'Raspberry Pi Pico',
    category: 'Kartlar',
    fields: [
      {
        key: 'clockMHz',
        label: t('İşlemci hızı (simülasyon)', 'CPU clock (simulation)'),
        kind: 'number',
        default: 125,
        unit: 'MHz',
        min: 10,
        max: 125,
        step: 5,
      },
    ],
    applyState: (el, s) => {
      el.led = !!s.builtinLed;
    },
  },
  led: {
    tag: 'wokwi-led',
    label: 'LED',
    category: 'Temel',
    fields: [
      {
        key: 'color',
        label: t('Renk', 'Color'),
        kind: 'select',
        default: 'red',
        options: LED_COLORS.map((c) => ({ value: c, label: LED_COLOR_LABELS[c] })),
      },
    ],
    applyProps: (el, p) => {
      el.color = (p.color as string) ?? 'red';
    },
    applyState: (el, s) => {
      const brightness = Number(s.brightness ?? 0);
      el.value = !s.burned && brightness > 0.01;
      el.brightness = Math.max(0.15, Math.min(1, brightness));
      el.label = s.burned ? t('YANDI', 'BURNED') : '';
      el.style.filter = s.burned ? 'grayscale(1) brightness(0.5)' : '';
    },
  },
  resistor: {
    tag: 'wokwi-resistor',
    label: t('Direnç', 'Resistor'),
    category: 'Temel',
    fields: [{ key: 'resistance', label: t('Direnç', 'Resistance'), kind: 'number', default: 220, unit: 'Ω' }],
    applyProps: (el, p) => {
      el.value = String(p.resistance ?? 220);
    },
  },
  pushbutton: {
    tag: 'wokwi-pushbutton',
    label: t('Buton', 'Pushbutton'),
    category: 'Giriş',
    fields: [
      {
        key: 'color',
        label: t('Renk', 'Color'),
        kind: 'select',
        default: 'green',
        options: BUTTON_COLORS.map((c) => ({ value: c, label: c })),
      },
      { key: 'bounce', label: t('Kontak sıçraması (bounce)', 'Contact bounce'), kind: 'checkbox', default: true },
    ],
    applyProps: (el, p) => {
      el.color = (p.color as string) ?? 'green';
    },
    bindInput: (el, send) => {
      const press = () => send('press');
      const release = () => send('release');
      el.addEventListener('button-press', press);
      el.addEventListener('button-release', release);
      return () => {
        el.removeEventListener('button-press', press);
        el.removeEventListener('button-release', release);
      };
    },
  },
  potentiometer: {
    tag: 'wokwi-potentiometer',
    label: t('Potansiyometre', 'Potentiometer'),
    category: 'Giriş',
    fields: [{ key: 'resistance', label: t('Toplam direnç', 'Total resistance'), kind: 'number', default: 10000, unit: 'Ω' }],
    applyProps: (el, p) => {
      el.value = Math.round(Number(p.value ?? 0.5) * 1023);
    },
    bindInput: (el, send) => {
      const knob = el as ElementHandle & { move(e: MouseEvent): void; up(): void; updateValue(v: number): void };
      const onInput = () => send('value', Number(el.value) / 1023);
      // The element only tracks the mouse while it is over the knob; follow it window-wide so dragging
      // outside keeps turning and releasing anywhere ends the turn.
      const onMove = (e: MouseEvent) => knob.move(e);
      const onUp = () => {
        knob.up();
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      const onDown = (e: MouseEvent) => {
        if (e.button !== 0) return;
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      };
      // Mouse wheel: fine adjustment (≈2% per notch) instead of zooming the canvas.
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        knob.updateValue(Number(el.value) + (e.deltaY < 0 ? 20 : -20));
      };
      el.addEventListener('input', onInput);
      el.addEventListener('mousedown', onDown, true);
      el.addEventListener('wheel', onWheel, { passive: false });
      return () => {
        onUp();
        el.removeEventListener('input', onInput);
        el.removeEventListener('mousedown', onDown, true);
        el.removeEventListener('wheel', onWheel);
      };
    },
  },
};

const glow = (el: ElementHandle, on: boolean, color: string) => {
  el.style.filter = on ? `drop-shadow(0 0 6px ${color})` : '';
};

const BT_BAUDS = ['1200', '2400', '4800', '9600', '19200', '38400', '57600', '115200'].map((v) => ({ value: v, label: `${v} baud` }));

const SEGMENT_COLORS = [
  { value: 'red', label: t('Kırmızı', 'Red') },
  { value: '#00ff66', label: t('Yeşil', 'Green') },
  { value: '#3399ff', label: t('Mavi', 'Blue') },
  { value: '#ffcc00', label: t('Sarı', 'Yellow') },
];

Object.assign(VISUALS, {
  'hc-sr04': {
    tag: 'wokwi-hc-sr04',
    label: t('Ultrasonik HC-SR04', 'Ultrasonic HC-SR04'),
    category: 'Sensör',
    fields: [{ key: 'distance', label: t('Mesafe', 'Distance'), kind: 'range', min: 0, max: 450, step: 1, default: 100, unit: 'cm', live: true }],
    applyState: (el, s) => glow(el, !!s.measuring, '#4fc3f7'),
  },
  pir: {
    tag: 'wokwi-pir-motion-sensor',
    label: t('PIR hareket', 'PIR motion'),
    category: 'Sensör',
    fields: [{ key: 'delay', label: t('Bekleme süresi', 'Delay time'), kind: 'range', min: 1, max: 60, step: 1, default: 5, unit: 's', live: true }],
    applyState: (el, s) => glow(el, !!s.motion, '#ff5252'),
    bindInput: (el, send) => {
      const onClick = () => send('press');
      el.addEventListener('click', onClick);
      el.title = t('Hareket oluşturmak için tıkla', 'Click to trigger motion');
      return () => el.removeEventListener('click', onClick);
    },
  },
  dht22: {
    tag: 'wokwi-dht22',
    label: t('DHT22 sıcaklık/nem', 'DHT22 temp/humidity'),
    category: 'Sensör',
    fields: [
      { key: 'temperature', label: t('Sıcaklık', 'Temperature'), kind: 'range', min: -40, max: 80, step: 0.1, default: 24, unit: '°C', live: true },
      { key: 'humidity', label: t('Nem', 'Humidity'), kind: 'range', min: 0, max: 100, step: 0.1, default: 40, unit: '%', live: true },
    ],
  },
  dht11: {
    tag: 'sim-dht11',
    label: t('DHT11 sıcaklık/nem', 'DHT11 temp/humidity'),
    category: 'Sensör',
    fields: [liveRange('temperature', t('Sıcaklık', 'Temperature'), 0, 50, 1, 24, '°C'), liveRange('humidity', t('Nem', 'Humidity'), 20, 90, 1, 40, '%')],
    applyState: (el, s) => {
      el.info = [`${Number(s.temperature).toFixed(0)} C`, `${Number(s.humidity).toFixed(0)} %`];
    },
  },
  ds18b20: {
    tag: 'sim-ds18b20',
    label: 'DS18B20 (1-Wire)',
    category: 'Sensör',
    fields: [{ key: 'temperature', label: t('Sıcaklık', 'Temperature'), kind: 'range', min: -55, max: 125, step: 0.1, default: 25, unit: '°C', live: true }],
    applyProps: (el, p) => {
      el.temperature = Number(p.temperature ?? 25);
    },
    applyState: (el, s) => {
      el.temperature = Number(s.temperature ?? 25);
    },
  },
  ldr: {
    tag: 'wokwi-photoresistor-sensor',
    label: t('LDR ışık modülü', 'LDR light sensor'),
    category: 'Sensör',
    fields: [
      { key: 'lux', label: t('Işık', 'Light'), kind: 'range', min: 0, max: 100000, step: 1, default: 100, unit: 'lux', live: true, log: true },
      { key: 'threshold', label: t('DO eşiği (trimpot)', 'DO threshold (trimpot)'), kind: 'range', min: 0, max: 1, step: 0.01, default: 0.5, live: true },
    ],
    applyState: (el, s) => {
      el.ledPower = !!s.powered;
      el.ledDO = !!s.doLow;
    },
  },
  ntc: {
    tag: 'wokwi-ntc-temperature-sensor',
    label: t('NTC sıcaklık modülü', 'NTC temperature sensor'),
    category: 'Sensör',
    fields: [{ key: 'temperature', label: t('Sıcaklık', 'Temperature'), kind: 'range', min: -24, max: 80, step: 0.5, default: 24, unit: '°C', live: true }],
  },
  'rgb-led': {
    tag: 'wokwi-rgb-led',
    label: 'RGB LED',
    category: 'Temel',
    fields: [
      {
        key: 'common',
        label: t('Ortak uç', 'Common pin'),
        kind: 'select',
        default: 'cathode',
        options: [
          { value: 'cathode', label: t('Katot (GND)', 'Cathode (GND)') },
          { value: 'anode', label: t('Anot (5V)', 'Anode (5V)') },
        ],
      },
    ],
    applyState: (el, s) => {
      el.ledRed = Number(s.red ?? 0);
      el.ledGreen = Number(s.green ?? 0);
      el.ledBlue = Number(s.blue ?? 0);
    },
  },
  nrf24l01: {
    tag: 'sim-nrf24l01',
    label: 'nRF24L01+ (2.4 GHz)',
    category: 'Kablosuz',
    fields: [
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 2000, step: 1, default: 0, unit: 'm', live: true, log: true },
    ],
    applyState: (el, s) => {
      const rssi = s.lastRssiDbm === null || s.lastRssiDbm === undefined ? '-' : `${Number(s.lastRssiDbm).toFixed(0)} dBm`;
      el.info = [
        `CH${s.channel} ${s.dataRateKbps}k ${s.mode}`,
        `TX ${s.sent} RX ${s.received}`,
        t(`kayip ${s.lost} cakisma ${s.collided}`, `lost ${s.lost} coll ${s.collided}`),
        `RSSI ${rssi}`,
      ];
      el.irqActive = !!s.irqActive;
    },
  },
  hc05: {
    tag: 'sim-hc05',
    label: 'HC-05 Bluetooth',
    category: 'Kablosuz',
    fields: [
      {
        key: 'role',
        label: t('Rol', 'Role'),
        kind: 'select',
        default: 'slave',
        options: [
          { value: 'slave', label: 'Slave (ROLE=0)' },
          { value: 'master', label: 'Master (ROLE=1)' },
        ],
      },
      {
        key: 'cmode',
        label: t('Bağlanma (CMODE)', 'Connect mode (CMODE)'),
        kind: 'select',
        default: '0',
        options: [
          { value: '0', label: t('Bağlı adrese (BIND)', 'Bound address (BIND)') },
          { value: '1', label: t('Herhangi slave', 'Any slave') },
        ],
      },
      { key: 'baud', label: t('Veri baud', 'Data baud'), kind: 'select', default: '9600', options: BT_BAUDS },
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 50, step: 1, default: 0, unit: 'm', live: true },
    ],
    applyState: (el, s) => {
      el.led = s.led;
      el.info = [`${s.mode} ${s.baud}`, s.connected ? t(`bagli: ${s.peer}`, `conn: ${s.peer}`) : t('bagli degil', 'disconnected'), `TX ${s.txBytes} RX ${s.rxBytes}`];
    },
  },
  hc06: {
    tag: 'sim-hc06',
    label: 'HC-06 Bluetooth',
    category: 'Kablosuz',
    fields: [
      { key: 'baud', label: t('Veri baud', 'Data baud'), kind: 'select', default: '9600', options: BT_BAUDS },
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 50, step: 1, default: 0, unit: 'm', live: true },
    ],
    applyState: (el, s) => {
      el.led = s.led;
      el.info = [`${s.baud} baud`, s.connected ? t(`bagli: ${s.peer}`, `conn: ${s.peer}`) : t('bagli degil', 'disconnected'), `TX ${s.txBytes} RX ${s.rxBytes}`];
    },
  },
  'bt-phone': {
    tag: 'sim-bt-phone',
    label: t('Sanal telefon (Bluetooth)', 'Virtual phone (Bluetooth)'),
    category: 'Kablosuz',
    fields: [
      { key: 'send', label: t('Gönderilecek metin', 'Text to send'), kind: 'text', default: '', live: true },
      { key: 'autoSend', label: t('Bağlanınca gönder', 'Send on connect'), kind: 'text', default: '' },
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 50, step: 1, default: 0, unit: 'm', live: true },
    ],
    applyState: (el, s) => {
      const lines = (s.lines as string[]).slice(-9).map((l) => l.slice(0, 17));
      el.info = [s.connected ? t('bagli', 'connected') : t('araniyor...', 'scanning...'), ...lines];
    },
  },
  'ble-phone': {
    tag: 'sim-ble-phone',
    label: t('Sanal telefon (BLE)', 'Virtual phone (BLE)'),
    category: 'Kablosuz',
    fields: [
      { key: 'targetName', label: t('Aranacak cihaz adı (boş: en yakın)', 'Target device name (empty: nearest)'), kind: 'text', default: '' },
      { key: 'send', label: t('Yaz (ilk yazılabilir karakteristik)', 'Write (first writable characteristic)'), kind: 'text', default: '', live: true },
      { key: 'read', label: t('Oku (UUID, ör. 2a37; * hepsi)', 'Read (UUID, e.g. 2a37; * all)'), kind: 'text', default: '', live: true },
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 100, step: 1, default: 0, unit: 'm', live: true },
    ],
    applyState: (el, s) => {
      const lines = (s.lines as string[]).slice(-8).map((l) => l.slice(0, 17));
      el.info = [s.connected ? t(`bagli ${s.mtu}`, `conn ${s.mtu}`) : t('araniyor...', 'scanning...'), ...lines];
    },
  },
  sx1276: {
    tag: 'sim-sx1276',
    label: 'LoRa SX1276 (RA-02)',
    category: 'Kablosuz',
    fields: [
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 200000, step: 10, default: 0, unit: 'm', live: true, log: true },
    ],
    applyState: (el, s) => {
      const rssi = s.lastRssiDbm === null || s.lastRssiDbm === undefined ? '-' : `${Number(s.lastRssiDbm).toFixed(0)} dBm`;
      el.info = [`${s.freqMHz} MHz SF${s.sf} ${s.bwKHz}k ${s.mode}`, `TX ${s.sent} RX ${s.received}`, t(`kayip ${s.lost} cakisma ${s.collided}`, `lost ${s.lost} coll ${s.collided}`), `RSSI ${rssi}`];
      el.dio0 = !!s.dio0Active;
    },
  },
  'rf433-tx': {
    tag: 'sim-rf433-tx',
    label: t('433 MHz verici (FS1000A)', '433 MHz transmitter (FS1000A)'),
    category: 'Kablosuz',
    fields: [
      { key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 1000, step: 1, default: 0, unit: 'm', live: true },
    ],
    applyState: (el, s) => {
      el.transmitting = !!s.transmitting;
      el.info = [s.powered ? (s.transmitting ? t('tasiyici AKTIF', 'carrier ON') : t('beklemede', 'idle')) : t('besleme yok', 'no power')];
    },
  },
  'rf433-rx': {
    tag: 'sim-rf433-rx',
    label: t('433 MHz alıcı (XY-MK-5V)', '433 MHz receiver (XY-MK-5V)'),
    category: 'Kablosuz',
    applyState: (el, s) => {
      const level = s.carrierDbm === null || s.carrierDbm === undefined ? '-' : `${Number(s.carrierDbm).toFixed(0)} dBm`;
      el.info = [s.powered ? (s.noise ? t('gurultu', 'noise') : s.signal ? t('sinyal var', 'signal') : t('sessiz', 'quiet')) : t('besleme yok', 'no power'), `RSSI ${level}`];
    },
  },
  servo: {
    tag: 'wokwi-servo',
    label: 'Servo (SG90)',
    category: 'Çıkış',
    applyState: (el, s) => easeServoAngle(el, Number(s.angle ?? 0)),
  },
  buzzer: {
    tag: 'wokwi-buzzer',
    label: t('Buzzer (pasif)', 'Buzzer (passive)'),
    category: 'Çıkış',
    fields: [{ key: 'sound', label: t('Ses çal', 'Play sound'), kind: 'checkbox', default: true, live: true }],
    applyState: (el, s) => {
      const f = Number(s.frequency ?? 0);
      el.hasSignal = f > 0;
      buzzerAudio.set(el, el.dataset.sound === 'off' ? 0 : f);
    },
    applyProps: (el, p) => {
      el.dataset.sound = p.sound === false ? 'off' : 'on';
    },
    bindInput: (el) => () => buzzerAudio.set(el, 0),
  },
  mpu6050: {
    tag: 'wokwi-mpu6050',
    label: t('MPU6050 ivme/jiroskop (I2C)', 'MPU6050 accel/gyro (I2C)'),
    category: 'Sensör',
    fields: [
      addressField(['0x68', '0x69'], '0x68', t('I2C adresi (AD0)', 'I2C address (AD0)')),
      liveRange('ax', t('İvme X', 'Accel X'), -16, 16, 0.01, 0, 'g'),
      liveRange('ay', t('İvme Y', 'Accel Y'), -16, 16, 0.01, 0, 'g'),
      liveRange('az', t('İvme Z', 'Accel Z'), -16, 16, 0.01, 1, 'g'),
      liveRange('gx', t('Jiroskop X', 'Gyro X'), -2000, 2000, 1, 0, '°/s'),
      liveRange('gy', t('Jiroskop Y', 'Gyro Y'), -2000, 2000, 1, 0, '°/s'),
      liveRange('gz', t('Jiroskop Z', 'Gyro Z'), -2000, 2000, 1, 0, '°/s'),
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -40, 85, 0.1, 25, '°C'),
    ],
  },
  bmp280: bmeVisual('sim-bmp280', t('BMP280 basınç/sıcaklık (I2C)', 'BMP280 pressure/temp (I2C)'), false),
  bme280: bmeVisual('sim-bme280', t('BME280 sıcaklık/nem/basınç (I2C)', 'BME280 temp/humidity/pressure (I2C)'), true),
  ds3231: {
    tag: 'sim-ds3231',
    label: 'DS3231 RTC (I2C)',
    category: 'Sensör',
    fields: [
      { key: 'datetime', label: t('Başlangıç zamanı (YYYY-AA-GG SS:DD:ss; boş = PC saati)', 'Start time (YYYY-MM-DD HH:MM:ss; empty = PC clock)'), kind: 'text', default: '' },
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -40, 85, 0.25, 25, '°C'),
    ],
    applyState: (el, s) => {
      el.powered = !!s.powered;
      el.info = s.powered
        ? [String(s.time), `${Number(s.temperature).toFixed(2)} C`, s.alarm1 || s.alarm2 ? `ALARM ${s.alarm1 ? 'A1 ' : ''}${s.alarm2 ? 'A2' : ''}` : t('alarm yok', 'no alarm')]
        : [t('besleme yok', 'no power')];
    },
  },
  ads1115: {
    tag: 'sim-ads1115',
    label: 'ADS1115 16-bit ADC (I2C)',
    category: 'Sensör',
    fields: [addressField(['0x48', '0x49', '0x4A', '0x4B'], '0x48', t('I2C adresi (ADDR boşken)', 'I2C address (ADDR floating)'))],
    applyState: (el, s) => {
      const v = (s.voltages as number[] | undefined) ?? [];
      el.info = s.powered ? v.map((x, i) => `A${i}: ${x.toFixed(3)} V`) : [t('besleme yok', 'no power')];
    },
  },
  hmc5883l: {
    tag: 'sim-hmc5883l',
    label: t('HMC5883L pusula (GY-271, I2C)', 'HMC5883L compass (GY-271, I2C)'),
    category: 'Sensör',
    fields: [
      liveRange('heading', t('Yön (kuzeyden)', 'Heading (from north)'), 0, 359, 1, 0, '°'),
      liveRange('strength', t('Yatay alan şiddeti', 'Horizontal field strength'), 0, 8, 0.01, 0.45, 'G'),
      liveRange('vertical', t('Dikey alan bileşeni', 'Vertical field component'), -8, 8, 0.01, 0.4, 'G'),
    ],
    applyState: (el, s) => {
      el.info = s.powered ? [t(`yon ${Number(s.heading).toFixed(1)}°`, `hdg ${Number(s.heading).toFixed(1)}°`), `B ${Number(s.strength).toFixed(2)} Z ${Number(s.vertical).toFixed(2)} G`] : [t('besleme yok', 'no power')];
    },
  },
  adxl345: {
    tag: 'sim-adxl345',
    label: t('ADXL345 ivmeölçer (GY-291, I2C)', 'ADXL345 accelerometer (GY-291, I2C)'),
    category: 'Sensör',
    fields: [liveRange('ax', t('İvme X', 'Accel X'), -16, 16, 0.01, 0, 'g'), liveRange('ay', t('İvme Y', 'Accel Y'), -16, 16, 0.01, 0, 'g'), liveRange('az', t('İvme Z', 'Accel Z'), -16, 16, 0.01, 1, 'g')],
    applyState: (el, s) => {
      el.powered = !!s.powered;
      el.info = s.powered
        ? [`${Number(s.ax).toFixed(2)} ${Number(s.ay).toFixed(2)} ${Number(s.az).toFixed(2)} g`, s.measuring ? t('olcum acik', 'measuring') : t('beklemede', 'standby')]
        : [t('besleme yok', 'no power')];
    },
  },
  itg3200: {
    tag: 'sim-itg3200',
    label: t('ITG3200 jiroskop (I2C)', 'ITG3200 gyroscope (I2C)'),
    category: 'Sensör',
    fields: [
      liveRange('gx', t('Jiroskop X', 'Gyro X'), -2000, 2000, 1, 0, '°/s'),
      liveRange('gy', t('Jiroskop Y', 'Gyro Y'), -2000, 2000, 1, 0, '°/s'),
      liveRange('gz', t('Jiroskop Z', 'Gyro Z'), -2000, 2000, 1, 0, '°/s'),
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -40, 105, 0.1, 25, '°C'),
    ],
    applyState: (el, s) => {
      el.powered = !!s.powered;
      el.info = s.powered
        ? [`${Number(s.gx).toFixed(0)} ${Number(s.gy).toFixed(0)} ${Number(s.gz).toFixed(0)} °/s`, `${Number(s.temperature).toFixed(1)} C${s.sleeping ? t(' uyku', ' sleep') : ''}`]
        : [t('besleme yok', 'no power')];
    },
  },
  tcs34725: {
    tag: 'sim-tcs34725',
    label: t('TCS34725 renk sensörü (I2C)', 'TCS34725 color sensor (I2C)'),
    category: 'Sensör',
    fields: [
      liveRange('red', t('Kırmızı', 'Red'), 0, 255, 1, 128, ''),
      liveRange('green', t('Yeşil', 'Green'), 0, 255, 1, 128, ''),
      liveRange('blue', t('Mavi', 'Blue'), 0, 255, 1, 128, ''),
      liveRange('brightness', t('Işık şiddeti', 'Light intensity'), 0, 100, 0.1, 10, '%'),
    ],
    applyState: (el, s) => {
      el.info = s.powered ? [`R${s.red} G${s.green} B${s.blue}`, `clear ${s.clear}`] : [t('besleme yok', 'no power')];
    },
  },
  mcp4725: {
    tag: 'sim-mcp4725',
    label: 'MCP4725 12-bit DAC (I2C)',
    category: 'Çıkış',
    fields: [addressField(['0x60', '0x62', '0x64'], '0x62', t('I2C taban adresi (A0 yüksekse +1)', 'I2C base address (+1 if A0 high)'))],
    applyState: (el, s) => {
      el.info = s.powered ? [`VOUT ${Number(s.voltage).toFixed(3)} V`, t(`kod ${s.code}${s.powerDown ? ' (kapali)' : ''}`, `code ${s.code}${s.powerDown ? ' (off)' : ''}`)] : [t('besleme yok', 'no power')];
    },
  },
  ms5611: {
    tag: 'sim-ms5611',
    label: t('MS5611 barometre (GY-63, I2C)', 'MS5611 barometer (GY-63, I2C)'),
    category: 'Sensör',
    fields: [liveRange('temperature', t('Sıcaklık', 'Temperature'), -40, 85, 0.1, 24, '°C'), liveRange('pressure', t('Basınç', 'Pressure'), 10, 1200, 0.1, 1013.25, 'hPa')],
    applyState: (el, s) => {
      el.powered = !!s.powered;
      el.info = s.powered ? [`${Number(s.temperature).toFixed(2)} C`, `${Number(s.pressure).toFixed(1)} hPa`] : [t('besleme yok', 'no power')];
    },
  },
  ms5837: {
    tag: 'sim-ms5837',
    label: t('MS5837 su altı basınç (I2C)', 'MS5837 underwater pressure (I2C)'),
    category: 'Sensör',
    fields: [
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -20, 85, 0.1, 24, '°C'),
      { ...liveRange('pressure', t('Basınç', 'Pressure'), 0, 30000, 0.1, 1013.25, 'hPa'), log: true },
    ],
    applyState: (el, s) => {
      el.info = s.powered ? [`${Number(s.temperature).toFixed(2)} C`, `${Number(s.pressure).toFixed(1)} hPa`] : [t('besleme yok', 'no power')];
    },
  },
  'tf-luna': {
    tag: 'sim-tf-luna',
    label: 'TF-Luna LiDAR (I2C)',
    category: 'Sensör',
    fields: [
      { key: 'address', label: t('I2C adresi (0x08..0x77)', 'I2C address (0x08..0x77)'), kind: 'text', default: '0x10' },
      liveRange('distance', t('Mesafe', 'Distance'), 0, 800, 1, 100, 'cm'),
      liveRange('amplitude', t('Sinyal genliği', 'Signal amplitude'), 0, 65535, 1, 1800, ''),
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -20, 80, 0.1, 28, '°C'),
    ],
    applyState: (el, s) => {
      el.info = s.powered
        ? [`${s.distance} cm`, `amp ${s.amplitude}  ${Number(s.temperature).toFixed(0)} C`, t(`adr 0x${Number(s.address).toString(16)}`, `addr 0x${Number(s.address).toString(16)}`)]
        : [t('besleme yok', 'no power')];
    },
  },
  'qtr-8rc': qtrVisual('sim-qtr-8rc', t('QTR-8RC yansıma dizisi (dijital)', 'QTR-8RC reflectance array (digital)')),
  'qtr-8a': qtrVisual('sim-qtr-8a', t('QTR-8A yansıma dizisi (analog)', 'QTR-8A reflectance array (analog)')),
  e32: {
    tag: 'sim-e32',
    label: 'EBYTE E32 LoRa (UART)',
    category: 'Kablosuz',
    fields: [{ key: 'extraDistance', label: t('Ek mesafe', 'Extra distance'), kind: 'range', min: 0, max: 100000, step: 10, default: 0, unit: 'm', live: true, log: true }],
    applyState: (el, s) => {
      el.info = s.powered
        ? [t(`mod ${s.mode}  kanal ${s.channel}`, `mode ${s.mode}  ch ${s.channel}`), t(`adr ${s.address}  ${s.baud} baud`, `addr ${s.address}  ${s.baud} baud`), `AUX ${s.aux ? 'H' : 'L'}  TX ${s.sent} RX ${s.received}`]
        : [t('besleme yok', 'no power')];
    },
  },
  'sbus-receiver': {
    tag: 'sim-sbus-receiver',
    label: t('SBUS alıcı (RC)', 'SBUS receiver (RC)'),
    category: 'Kablosuz',
    fields: [
      { key: 'inverted', label: t('Ters çevrilmiş ham sinyal (inverter yok)', 'Raw inverted signal (no inverter)'), kind: 'checkbox', default: false },
      { key: 'parity', label: t('Çift parite (8E2)', 'Even parity (8E2)'), kind: 'checkbox', default: true },
      ...Array.from({ length: 8 }, (_, i) => liveRange(`ch${i + 1}`, t(`Kanal ${i + 1}`, `Channel ${i + 1}`), 172, 1811, 1, 992, '')),
      { key: 'frameLost', label: t('Kare kaybı bayrağı', 'Frame lost flag'), kind: 'checkbox', default: false, live: true },
      { key: 'failsafe', label: t('Failsafe bayrağı', 'Failsafe flag'), kind: 'checkbox', default: false, live: true },
    ],
    applyState: (el, s) => {
      const ch = (s.channels as number[] | undefined) ?? [];
      const flags = `${s.failsafe ? ' FS' : ''}${s.frameLost ? ' LOST' : ''}`;
      el.powered = !!s.powered;
      el.info = s.powered
        ? [`1:${ch[0]} 2:${ch[1]} 3:${ch[2]} 4:${ch[3]}`, `5:${ch[4]} 6:${ch[5]} 7:${ch[6]} 8:${ch[7]}`, t(`kare ${s.frames}${flags}`, `frame ${s.frames}${flags}`)]
        : [t('besleme yok', 'no power')];
    },
  },
  ax12a: {
    tag: 'sim-ax12a',
    label: t('AX-12A servo (seri)', 'AX-12A servo (serial)'),
    category: 'Çıkış',
    fields: [
      { key: 'servoId', label: 'Servo ID', kind: 'number', default: 1, min: 0, max: 253 },
      { key: 'position', label: t('Başlangıç konumu (0..1023)', 'Initial position (0..1023)'), kind: 'number', default: 512, min: 0, max: 1023 },
      liveRange('temperature', t('Sıcaklık', 'Temperature'), -20, 100, 1, 30, '°C'),
      liveRange('load', t('Yük', 'Load'), 0, 1023, 1, 0, ''),
    ],
    applyState: (el, s) => {
      el.angle = Number(s.angle);
      el.info = s.powered
        ? [
            t(`ID ${s.id}  konum ${s.position}`, `ID ${s.id}  pos ${s.position}`),
            t(`${Number(s.angle).toFixed(1)}°  hedef ${s.goal}`, `${Number(s.angle).toFixed(1)}°  goal ${s.goal}`),
            t(`hiz ${s.speed}  tork ${s.torque ? 'acik' : 'kapali'}`, `spd ${s.speed}  trq ${s.torque ? 'on' : 'off'}`),
            t(`${Number(s.temperature).toFixed(0)} C  yuk ${s.load}${s.moving ? '  >>' : ''}`, `${Number(s.temperature).toFixed(0)} C  load ${s.load}${s.moving ? '  >>' : ''}`),
          ]
        : [t('besleme yok', 'no power')];
    },
  },
  'motor-shield': {
    tag: 'sim-motor-shield',
    label: t('L293D motor kalkanı', 'L293D motor shield'),
    category: 'Çıkış',
    applyState: (el, s) => {
      const supply = Number(s.supply);
      const out = (s.out as number[][] | undefined) ?? [];
      const dir = (m: number) => {
        const diff = (out[m]?.[0] ?? 0) - (out[m]?.[1] ?? 0);
        return `M${m + 1} ${diff > 1 ? t('ileri', 'fwd') : diff < -1 ? t('geri', 'rev') : t('dur', 'stop')}`;
      };
      el.powered = supply >= 4.5;
      el.info = [`VIN ${supply.toFixed(1)} V${s.enabled ? '' : t(' (cikis kapali)', ' (out off)')}`, `${dir(0)}  ${dir(1)}`, `${dir(2)}  ${dir(3)}`];
    },
  },
  breadboard: {
    tag: 'sim-breadboard',
    label: t('Breadboard (830 delik)', 'Breadboard (830 points)'),
    category: 'Temel',
  },
  battery: {
    tag: 'sim-battery',
    label: t('Pil / batarya (harici besleme)', 'Battery / external supply'),
    category: 'Temel',
    fields: [liveRange('voltage', t('Gerilim', 'Voltage'), 0, 48, 0.1, 12, 'V')],
    applyState: (el, s) => {
      el.info = [`${Number(s.voltage).toFixed(1)} V`];
    },
  },
  hx711: {
    tag: 'wokwi-hx711',
    label: t('HX711 + yük hücresi', 'HX711 + load cell'),
    category: 'Sensör',
    fields: [
      liveRange('weight', t('Ağırlık', 'Weight'), 0, 5000, 1, 0, 'g'),
      { key: 'scale', label: t('Kalibrasyon faktörü (sayım/g)', 'Calibration factor (counts/g)'), kind: 'number', default: 420, min: 1, max: 100000 },
      {
        key: 'rate',
        label: t('Örnekleme hızı (RATE)', 'Sample rate (RATE)'),
        kind: 'select',
        default: '10',
        options: [
          { value: '10', label: '10 SPS' },
          { value: '80', label: '80 SPS' },
        ],
      },
    ],
  },
  'relay-module': {
    tag: 'sim-relay-module',
    label: t('Röle modülü', 'Relay module'),
    category: 'Çıkış',
    fields: [
      {
        key: 'trigger',
        label: t('Tetikleme', 'Trigger'),
        kind: 'select',
        default: 'high',
        options: [
          { value: 'high', label: t('HIGH ile çeker', 'Active HIGH') },
          { value: 'low', label: t('LOW ile çeker (optokuplörlü)', 'Active LOW (optocoupler)') },
        ],
      },
    ],
    applyState: (el, s) => {
      el.on = !!s.on;
      el.powered = !!s.powered;
    },
  },
  '7segment': {
    tag: 'wokwi-7segment',
    label: '7 segment',
    category: 'Çıkış',
    fields: [
      {
        key: 'digits',
        label: t('Hane', 'Digits'),
        kind: 'select',
        default: '1',
        options: ['1', '2', '4'].map((d) => ({ value: d, label: d })),
      },
      {
        key: 'common',
        label: t('Ortak uç', 'Common pin'),
        kind: 'select',
        default: 'cathode',
        options: [
          { value: 'cathode', label: t('Katot (GND)', 'Cathode (GND)') },
          { value: 'anode', label: t('Anot (5V)', 'Anode (5V)') },
        ],
      },
      { key: 'color', label: t('Renk', 'Color'), kind: 'select', default: 'red', options: SEGMENT_COLORS },
    ],
    applyProps: (el, p) => {
      const digits = Number(p.digits ?? 1);
      el.digits = digits;
      el.colon = digits === 4;
      el.color = (p.color as string) ?? 'red';
      el.values = new Array(8 * digits).fill(0);
    },
    applyState: (el, s) => {
      el.values = (s.segments as number[] | undefined) ?? [];
      el.colonValue = !!s.colon;
    },
  },
  'ky-040': {
    tag: 'wokwi-ky-040',
    label: 'Rotary encoder KY-040',
    category: 'Giriş',
    bindInput: (el, send) => {
      const knob = el as ElementHandle & { clockwiseStep(): void; counterClockwiseStep(): void };
      const cw = () => send('set', 1, 'rotate');
      const ccw = () => send('set', -1, 'rotate');
      const press = () => send('press');
      const release = () => send('release');
      // Mouse wheel turns the knob one detent per notch instead of zooming the canvas.
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.deltaY < 0) knob.clockwiseStep();
        else knob.counterClockwiseStep();
      };
      el.addEventListener('rotate-cw', cw);
      el.addEventListener('rotate-ccw', ccw);
      el.addEventListener('button-press', press);
      el.addEventListener('button-release', release);
      el.addEventListener('wheel', onWheel, { passive: false });
      el.title = t('Ok tuşlarına tıkla ya da fare tekerleği: döndür; ortadaki düğmeye bas: buton', 'Click arrows or scroll wheel: rotate; press center: button');
      return () => {
        el.removeEventListener('rotate-cw', cw);
        el.removeEventListener('rotate-ccw', ccw);
        el.removeEventListener('button-press', press);
        el.removeEventListener('button-release', release);
        el.removeEventListener('wheel', onWheel);
      };
    },
  },
  'analog-joystick': {
    tag: 'wokwi-analog-joystick',
    label: 'Analog joystick',
    category: 'Giriş',
    bindInput: (el, send) => {
      // The element reports xValue +1 = left and yValue +1 = up; the part uses +x = right, +y = down.
      const onInput = () => {
        send('set', -Number(el.xValue), 'x');
        send('set', -Number(el.yValue), 'y');
      };
      const press = () => send('press');
      const release = () => send('release');
      el.addEventListener('input', onInput);
      el.addEventListener('button-press', press);
      el.addEventListener('button-release', release);
      return () => {
        el.removeEventListener('input', onInput);
        el.removeEventListener('button-press', press);
        el.removeEventListener('button-release', release);
      };
    },
  },
  'membrane-keypad': {
    tag: 'wokwi-membrane-keypad',
    label: t('Keypad 4x4 (membran)', 'Keypad 4x4 (membrane)'),
    category: 'Giriş',
    // wokwi pinInfo (y=338) assumes the ribbon connector is drawn; without it the pins fall outside the keypad.
    applyProps: (el) => {
      el.connector = true;
    },
    bindInput: (el, send) => {
      const keyOf = (e: Event) => {
        const { row, column } = (e as CustomEvent<{ row: number; column: number }>).detail;
        return `${row},${column}`;
      };
      const press = (e: Event) => send('press', undefined, keyOf(e));
      const release = (e: Event) => send('release', undefined, keyOf(e));
      el.addEventListener('button-press', press);
      el.addEventListener('button-release', release);
      return () => {
        el.removeEventListener('button-press', press);
        el.removeEventListener('button-release', release);
      };
    },
  },
  'ir-receiver': {
    tag: 'wokwi-ir-receiver',
    label: t('IR alıcı (38 kHz)', 'IR receiver (38 kHz)'),
    category: 'Sensör',
  },
  'ir-remote': {
    tag: 'wokwi-ir-remote',
    label: t('IR kumanda', 'IR remote'),
    category: 'Giriş',
    bindInput: (el, send) => {
      const press = (e: Event) => send('press', (e as CustomEvent<{ irCode: number }>).detail.irCode);
      const release = () => send('release');
      el.addEventListener('button-press', press);
      el.addEventListener('button-release', release);
      return () => {
        el.removeEventListener('button-press', press);
        el.removeEventListener('button-release', release);
      };
    },
  },
  'slide-switch': {
    tag: 'wokwi-slide-switch',
    label: t('Kaydırmalı anahtar', 'Slide switch'),
    category: 'Giriş',
    applyProps: (el, p) => {
      el.value = Number(p.value ?? 0);
    },
    bindInput: (el, send) => {
      const onInput = () => send('value', Number(el.value));
      el.addEventListener('input', onInput);
      return () => el.removeEventListener('input', onInput);
    },
  },
  'dip-switch-8': {
    tag: 'wokwi-dip-switch-8',
    label: t('DIP anahtar (8)', 'DIP switch (8)'),
    category: 'Giriş',
    applyProps: (el, p) => {
      const mask = Number(p.value ?? 0);
      el.values = Array.from({ length: 8 }, (_, i) => (mask >> i) & 1);
    },
    bindInput: (el, send) => {
      const onChange = (e: Event) => {
        const index = Number((e as CustomEvent<number>).detail);
        send('set', Number((el.values as number[])[index]), String(index + 1));
      };
      el.addEventListener('switch-change', onChange);
      return () => el.removeEventListener('switch-change', onChange);
    },
  },
  'gas-sensor': {
    tag: 'wokwi-gas-sensor',
    label: t('Gaz sensörü MQ-2', 'Gas sensor MQ-2'),
    category: 'Sensör',
    fields: [
      liveRange('ppm', t('Gaz', 'Gas'), 0, 10000, 10, 200, 'ppm'),
      { key: 'threshold', label: t('DO eşiği (trimpot)', 'DO threshold (trimpot)'), kind: 'range', min: 0, max: 1, step: 0.01, default: 0.5, live: true },
    ],
    applyState: (el, s) => {
      el.ledPower = !!s.powered;
      el.ledD0 = !!s.powered && !s.doHigh;
    },
  },
  'soil-moisture': {
    tag: 'sim-analog-module',
    label: t('Toprak nemi sensörü', 'Soil moisture sensor'),
    category: 'Sensör',
    fields: [
      liveRange('moisture', t('Nem', 'Moisture'), 0, 100, 1, 30, '%'),
      { key: 'threshold', label: t('DO eşiği (trimpot)', 'DO threshold (trimpot)'), kind: 'range', min: 0, max: 1, step: 0.01, default: 0.6, live: true },
    ],
    applyProps: (el) => {
      el.kind = 'soil';
    },
    applyState: (el, s) => {
      el.ledPower = !!s.powered;
      el.ledDo = !!s.powered && !s.doHigh;
      el.info = [t(`Nem ${Math.round(Number(s.moisture))} %`, `Moist ${Math.round(Number(s.moisture))} %`)];
    },
  },
  'rain-sensor': {
    tag: 'sim-analog-module',
    label: t('Yağmur sensörü', 'Rain sensor'),
    category: 'Sensör',
    fields: [
      liveRange('wetness', t('Islaklık', 'Wetness'), 0, 100, 1, 0, '%'),
      { key: 'threshold', label: t('DO eşiği (trimpot)', 'DO threshold (trimpot)'), kind: 'range', min: 0, max: 1, step: 0.01, default: 0.6, live: true },
    ],
    applyProps: (el) => {
      el.kind = 'rain';
    },
    applyState: (el, s) => {
      el.ledPower = !!s.powered;
      el.ledDo = !!s.powered && !s.doHigh;
      el.info = [t(`Islak ${Math.round(Number(s.wetness))} %`, `Wet ${Math.round(Number(s.wetness))} %`)];
    },
  },
  'sound-sensor': {
    tag: 'wokwi-small-sound-sensor',
    label: t('Ses sensörü (KY-038)', 'Sound sensor (KY-038)'),
    category: 'Sensör',
    fields: [
      liveRange('level', t('Ses seviyesi', 'Sound level'), 0, 100, 1, 10, '%'),
      { key: 'threshold', label: t('DO eşiği (trimpot)', 'DO threshold (trimpot)'), kind: 'range', min: 0, max: 1, step: 0.01, default: 0.5, live: true },
    ],
    applyState: (el, s) => {
      el.ledPower = !!s.powered;
      el.ledSignal = !!s.powered && !!s.doHigh;
    },
  },
  'led-bar-graph': {
    tag: 'wokwi-led-bar-graph',
    label: 'LED bar graph (10)',
    category: 'Temel',
    fields: [
      {
        key: 'color',
        label: t('Renk', 'Color'),
        kind: 'select',
        default: 'red',
        options: LED_COLORS.map((c) => ({ value: c, label: LED_COLOR_LABELS[c] })),
      },
    ],
    applyProps: (el, p) => {
      el.color = (p.color as string) ?? 'red';
    },
    applyState: (el, s) => {
      el.values = ((s.brightness as number[] | undefined) ?? []).map((b) => (b > 0.05 ? 1 : 0));
    },
  },
} satisfies Record<string, PartVisual>);

const formatCardUid = (text: string): string => {
  const hex = text.replace(/[^0-9a-fA-F]/g, '').toUpperCase().padEnd(8, '0').slice(0, 8);
  return hex.match(/.{2}/g)!.join(':');
};

Object.assign(VISUALS, {
  'stepper-28byj': {
    tag: 'sim-stepper-28byj',
    label: t('Step motor 28BYJ-48 + ULN2003', 'Stepper motor 28BYJ-48 + ULN2003'),
    category: 'Çıkış',
    applyState: (el, s) => {
      el.angle = Number(s.angleMod ?? 0);
      el.phases = Number(s.phases ?? 0);
      const missed = Number(s.missedSteps ?? 0);
      el.caption = `${Number(s.angle ?? 0).toFixed(1)}°${missed ? t(` (kaçan ${missed})`, ` (missed ${missed})`) : ''}`;
    },
  },
  a4988: {
    tag: 'sim-a4988',
    label: 'A4988 + NEMA17',
    category: 'Çıkış',
    applyState: (el, s) => {
      el.info = [
        t(`Açı ${Number(s.angle ?? 0).toFixed(1)}°  adım ${s.stepCount}`, `Angle ${Number(s.angle ?? 0).toFixed(1)}°  step ${s.stepCount}`),
        t(`1/${s.microsteps} (${s.stepsPerRev} adım/tur)`, `1/${s.microsteps} (${s.stepsPerRev} step/rev)`),
        s.enabled ? (s.motorPowered ? t('etkin', 'enabled') : t('VMOT yok', 'no VMOT')) : t('EN HIGH: kapalı', 'EN HIGH: off'),
      ];
    },
  },
  l298n: {
    tag: 'sim-l298n',
    label: t('L298N motor sürücü', 'L298N motor driver'),
    category: 'Çıkış',
    fields: [
      { key: 'enaJumper', label: t('ENA jumper takılı', 'ENA jumper installed'), kind: 'checkbox', default: true },
      { key: 'enbJumper', label: t('ENB jumper takılı', 'ENB jumper installed'), kind: 'checkbox', default: true },
    ],
    applyState: (el, s) => {
      el.ledPower = !!s.logicOk;
      el.info = [`Motor ${Number(s.motorSupply ?? 0).toFixed(1)} V`, `ENA ${s.enA ? t('açık', 'on') : t('kapalı', 'off')}  ENB ${s.enB ? t('açık', 'on') : t('kapalı', 'off')}`, s.logicOk ? t('mantık 5V tamam', 'logic 5V ok') : t('mantık 5V yok', 'no logic 5V')];
    },
  },
  'dc-motor': {
    tag: 'sim-dc-motor',
    label: 'DC motor',
    category: 'Çıkış',
    fields: [
      {
        key: 'ratedVoltage',
        label: t('Anma gerilimi', 'Rated voltage'),
        kind: 'select',
        default: '6',
        options: [
          { value: '3', label: t('3 V (oyuncak)', '3 V (hobby)') },
          { value: '6', label: t('6 V (TT sarı motor)', '6 V (yellow TT motor)') },
          { value: '12', label: '12 V' },
          { value: '24', label: '24 V' },
        ],
      },
    ],
    applyState: (el, s) => {
      el.angle = Number(s.angle ?? 0);
      el.rpm = Number(s.rpm ?? 0);
    },
  },
  mfrc522: {
    tag: 'sim-mfrc522',
    label: t('MFRC522 RFID okuyucu', 'MFRC522 RFID reader'),
    category: 'Sensör',
    applyState: (el, s) => {
      el.info = [s.powered ? (s.antenna ? t('anten açık', 'antenna on') : t('anten kapalı', 'antenna off')) : t('besleme yok', 'no power'), s.lastUid ? `UID ${s.lastUid}` : t('kart yok', 'no card'), t(`çerçeve ${s.frames}${s.crypto ? '  kripto' : ''}`, `frame ${s.frames}${s.crypto ? '  crypto' : ''}`)];
    },
  },
  'rfid-card': {
    tag: 'sim-rfid-card',
    label: t('RFID kartı (MIFARE 1K)', 'RFID card (MIFARE 1K)'),
    category: 'Sensör',
    fields: [
      { key: 'uid', label: t('UID (4 bayt hex)', 'UID (4-byte hex)'), kind: 'text', default: 'DEADBEEF' },
      { key: 'near', label: t('Okuyucuya yakın', 'Near reader'), kind: 'checkbox', default: false, live: true },
    ],
    applyProps: (el, p) => {
      el.uid = formatCardUid(String(p.uid ?? 'DEADBEEF'));
      el.near = p.near === true;
    },
    applyState: (el, s) => {
      el.near = !!s.near;
    },
    bindInput: (el, send) => {
      const toggle = () => send('set', el.near ? 0 : 1, 'near');
      el.addEventListener('click', toggle);
      return () => el.removeEventListener('click', toggle);
    },
  },
  neo6m: {
    tag: 'sim-neo6m',
    label: 'NEO-6M GPS',
    category: 'Sensör',
    fields: [
      { key: 'fix', label: t('Konum sabitlendi (fix)', 'Position locked (fix)'), kind: 'checkbox', default: true, live: true },
      { key: 'latitude', label: t('Enlem', 'Latitude'), kind: 'range', min: -90, max: 90, step: 0.0001, default: 39.9334, unit: '°', live: true },
      { key: 'longitude', label: t('Boylam', 'Longitude'), kind: 'range', min: -180, max: 180, step: 0.0001, default: 32.8597, unit: '°', live: true },
      liveRange('altitude', t('İrtifa', 'Altitude'), 0, 9000, 1, 850, 'm'),
      liveRange('speed', t('Hız', 'Speed'), 0, 300, 1, 0, t('km/s', 'km/h')),
      liveRange('course', t('Yön', 'Course'), 0, 359, 1, 0, '°'),
      liveRange('satellites', t('Uydu sayısı', 'Satellites'), 0, 12, 1, 8, ''),
      { key: 'datetime', label: t('Başlangıç zamanı (UTC, ISO; boş = PC saati)', 'Start time (UTC, ISO; empty = PC clock)'), kind: 'text', default: '' },
    ],
    applyState: (el, s) => {
      el.pps = !!s.powered && !!s.fix;
      el.info = s.powered
        ? s.fix
          ? [`${Number(s.latitude).toFixed(4)} ${Number(s.longitude).toFixed(4)}`, t(`${s.satellites} uydu ${Math.round(Number(s.speed))} km/s`, `${s.satellites} sats ${Math.round(Number(s.speed))} km/h`), String(s.time).slice(11, 19)]
          : [t('fix yok', 'no fix'), t('aranıyor...', 'searching...')]
        : [t('besleme yok', 'no power')];
    },
  },
  'sd-card': {
    tag: 'sim-sd-card',
    label: t('SD kart modülü', 'SD card module'),
    category: 'Sensör',
    applyState: (el, s) => {
      const files = (s.files as { name: string; size: number }[] | undefined) ?? [];
      el.info = s.powered
        ? [`${s.initialized ? t('hazır', 'ready') : t('başlatılmadı', 'uninit')} ${s.capacityMb} MB`, ...(files.length ? files.slice(0, 2).map((f) => `${f.name} ${f.size} B`) : [t('dosya yok', 'no files')]), ...(files.length > 2 ? [t(`+${files.length - 2} dosya`, `+${files.length - 2} files`)] : [])]
        : [t('besleme yok', 'no power')];
    },
  },
  esp01: {
    tag: 'sim-esp01',
    label: 'ESP-01 (ESP8266 AT)',
    category: 'Kablosuz',
    fields: [{ key: 'networks', label: t('Sanal ağlar (ssid:parola;...)', 'Virtual networks (ssid:password;...)'), kind: 'text', default: 'HomeWiFi:12345678;GuestNet:' }],
    applyState: (el, s) => {
      el.powered = !!s.powered;
      el.info = s.powered
        ? [s.running ? t(`mod ${s.mode}  ${s.baud} baud`, `mode ${s.mode}  ${s.baud} baud`) : t('kapalı (CH_PD?)', 'off (CH_PD?)'), s.ip ? `${s.ssid} ${s.ip}` : t('Wi-Fi bağlı değil', 'Wi-Fi not conn.'), t(`bağlantı ${s.connections}${s.serverPort ? `  sunucu :${s.serverPort}` : ''}`, `conn ${s.connections}${s.serverPort ? `  srv :${s.serverPort}` : ''}`)]
        : [t('besleme yok', 'no power')];
    },
  },
} satisfies Record<string, PartVisual>);

export function visualFor(def: PartDef): PartVisual | undefined {
  return VISUALS[def.type];
}

/** Keys of live fields: they change while running and must not rebuild the element. */
export function liveKeys(def: PartDef): Set<string> {
  return new Set(VISUALS[def.type]?.fields?.filter((f) => f.live).map((f) => f.key) ?? []);
}
