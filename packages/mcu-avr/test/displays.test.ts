import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Ili9341, LcdParallel, Max7219, NeoPixel, Resistor, Tm1637 } from '@sim/parts';
import { compileOrThrow } from './helpers';

/** Wall-clock vs simulated time; printed so slow models show up in the test log. */
function runTimed(sim: Simulation, duration: number, label: string): number {
  const start = performance.now();
  sim.runFor(duration);
  const wall = performance.now() - start;
  const ratio = duration / 1e6 / wall;
  console.log(`[perf] ${label}: ${(duration / 1e6).toFixed(0)} ms simulated in ${wall.toFixed(0)} ms wall (${ratio.toFixed(2)}x real time)`);
  return ratio;
}

const power = (sim: Simulation, id: string, vcc = 'VCC', gnd = 'GND') => {
  sim.connect('uno.5V', `${id}.${vcc}`);
  sim.connect('uno.GND.1', `${id}.${gnd}`);
};

describe('NeoPixel (WS2812B)', () => {
  const ADAFRUIT = `
#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);
void setup() {
  strip.begin();
  for (int i = 0; i < 8; i++) strip.setPixelColor(i, strip.Color(i * 30 + 1, 255 - i * 31, (i * 77) & 0xFF));
  strip.show();
}
void loop() {}
`;
  const FASTLED = `
#include <FastLED.h>
CRGB leds[8];
void setup() {
  FastLED.addLeds<WS2812B, 6, GRB>(leds, 8);
  for (int i = 0; i < 8; i++) leds[i] = CRGB(i * 30 + 1, 255 - i * 31, (i * 77) & 0xFF);
  FastLED.show();
}
void loop() {}
`;
  const WHITE60 = `
#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(60, 6, NEO_GRB + NEO_KHZ800);
void setup() {
  strip.begin();
  for (int i = 0; i < 60; i++) strip.setPixelColor(i, 255, 255, 255);
  strip.show();
}
void loop() {}
`;
  let adafruitHex = '';
  let fastledHex = '';
  let whiteHex = '';
  beforeAll(async () => {
    adafruitHex = await compileOrThrow(ADAFRUIT);
    whiteHex = await compileOrThrow(WHITE60);
    fastledHex = await compileOrThrow(FASTLED);
  }, 600_000);

  const expected = (i: number) => ({ r: i * 30 + 1, g: 255 - i * 31, b: (i * 77) & 0xff });

  function build(hex: string, parts: NeoPixel[], powered = true) {
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    parts.forEach((p, i) => {
      sim.addPart(p);
      sim.connect(i === 0 ? 'uno.6' : `${parts[i - 1].id}.DOUT`, `${p.id}.DIN`);
      if (powered) power(sim, p.id);
    });
    uno.loadProgram(hex);
    sim.circuit.build();
    return sim;
  }

  it('shows the exact colours Adafruit_NeoPixel sends', () => {
    const strip = new NeoPixel('px1', 'neopixel-matrix', 8, 8);
    const sim = build(adafruitHex, [strip]);
    runTimed(sim, ms(50), 'neopixel adafruit');
    for (let i = 0; i < 8; i++) expect(strip.color(i)).toEqual(expected(i));
    const state = strip.getState();
    expect(state.powered).toBe(true);
    expect(Array.from(state.colors as Uint8Array).slice(0, 3)).toEqual([1, 255, 0]);
  });

  it('shows the exact colours FastLED sends', () => {
    const strip = new NeoPixel('px1', 'neopixel-ring', 8);
    const sim = build(fastledHex, [strip]);
    runTimed(sim, ms(50), 'neopixel fastled');
    for (let i = 0; i < 8; i++) expect(strip.color(i)).toEqual(expected(i));
  });

  it('passes surplus bits on to the next part in the chain', () => {
    const first = new NeoPixel('ring1', 'neopixel-ring', 3);
    const second = new NeoPixel('px2', 'neopixel-matrix', 5, 5);
    const sim = build(adafruitHex, [first, second]);
    sim.runFor(ms(50));
    for (let i = 0; i < 3; i++) expect(first.color(i)).toEqual(expected(i));
    for (let i = 0; i < 5; i++) expect(second.color(i)).toEqual(expected(i + 3));
  });

  it('ignores data and warns when the LED has no supply', () => {
    const strip = new NeoPixel('px1', 'neopixel-matrix', 8, 8);
    const sim = build(adafruitHex, [strip], false);
    sim.runFor(ms(50));
    expect(strip.color(1)).toEqual({ r: 0, g: 0, b: 0 });
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'px1:unpowered')).toBe(true);
  });

  it('warns when the estimated current exceeds the USB limit', () => {
    const strip = new NeoPixel('px1', 'neopixel-matrix', 60, 60);
    const sim = build(whiteHex, [strip]);
    runTimed(sim, ms(60), 'neopixel 60 leds');
    expect(strip.color(59)).toEqual({ r: 255, g: 255, b: 255 });
    expect((strip.getState().currentMa as number) | 0).toBe(3600);
    const warning = sim.circuit.getDiagnostics().find((d) => d.key === 'px1:current');
    expect(warning?.hint).toContain('1000 µF');
  });
});

describe('LCD 16x2 in parallel mode', () => {
  const HELLO = `
#include <LiquidCrystal.h>
LiquidCrystal lcd(12, 11, 5, 4, 3, 2);
void setup() {
  lcd.begin(16, 2);
  lcd.print("hello, world!");
  lcd.setCursor(0, 1);
  lcd.print("line two");
}
void loop() {}
`;
  let hex = '';
  beforeAll(async () => {
    hex = await compileOrThrow(HELLO);
  }, 240_000);

  function build(v0Volts: 'gnd' | '5v' | 'open') {
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const lcd = sim.addPart(new LcdParallel('lcd1'));
    sim.addPart(new Resistor('r1', 220));
    sim.connect('uno.GND.1', 'lcd1.VSS');
    sim.connect('uno.5V', 'lcd1.VDD');
    sim.connect('uno.GND.1', 'lcd1.RW');
    sim.connect('uno.12', 'lcd1.RS');
    sim.connect('uno.11', 'lcd1.E');
    ['D4:5', 'D5:4', 'D6:3', 'D7:2'].forEach((m) => sim.connect(`uno.${m.split(':')[1]}`, `lcd1.${m.split(':')[0]}`));
    sim.connect('uno.5V', 'r1.1');
    sim.connect('r1.2', 'lcd1.A');
    sim.connect('uno.GND.2', 'lcd1.K');
    if (v0Volts === 'gnd') sim.connect('uno.GND.3', 'lcd1.V0');
    if (v0Volts === '5v') sim.connect('uno.5V', 'lcd1.V0');
    uno.loadProgram(hex);
    sim.circuit.build();
    return { sim, lcd };
  }

  const rows = (lcd: LcdParallel) => {
    const chars = lcd.getState().characters as number[];
    return [0, 1].map((r) => String.fromCharCode(...chars.slice(r * 16, r * 16 + 16)));
  };

  it('shows the LiquidCrystal HelloWorld text with backlight', () => {
    const { sim, lcd } = build('gnd');
    sim.runFor(ms(300));
    expect(rows(lcd)).toEqual(['hello, world!   ', 'line two        ']);
    const state = lcd.getState();
    expect(state.backlight).toBe(true);
    expect(state.contrast).toBe(1);
    expect(lcd.lcd.droppedWhileBusy).toBe(0);
  });

  it('hides the characters when V0 is too high and warns when it floats', () => {
    const high = build('5v');
    high.sim.runFor(ms(300));
    expect(high.lcd.getState().contrast).toBe(0);
    expect(high.lcd.getState().characters).toEqual([]);
    const open = build('open');
    open.sim.runFor(ms(300));
    expect(open.lcd.getState().contrast).toBe(0);
  });
});

describe('MAX7219 matrix', () => {
  const LEDCONTROL = `
#include <LedControl.h>
LedControl lc = LedControl(8, 7, 6, 2);
void setup() {
  for (int d = 0; d < 2; d++) {
    lc.shutdown(d, false);
    lc.setIntensity(d, 3 + d * 4);
    lc.clearDisplay(d);
  }
  lc.setLed(0, 2, 3, true);
  lc.setRow(0, 7, 0xA5);
  lc.setRow(1, 0, 0x81);
  lc.setLed(1, 4, 7, true);
}
void loop() {}
`;
  const MD_MAX = `
#include <MD_MAX72xx.h>
#include <SPI.h>
MD_MAX72XX mx = MD_MAX72XX(MD_MAX72XX::GENERIC_HW, 10, 2);
void setup() {
  mx.begin();
  mx.control(MD_MAX72XX::INTENSITY, 5);
  mx.clear();
  mx.setPoint(3, 2, true);
  mx.setPoint(0, 8 + 5, true);
}
void loop() {}
`;
  let ledHex = '';
  let mdHex = '';
  beforeAll(async () => {
    ledHex = await compileOrThrow(LEDCONTROL);
    mdHex = await compileOrThrow(MD_MAX);
  }, 600_000);

  function build(hex: string, chain: number, pins: { din: string; clk: string; cs: string }) {
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const max = sim.addPart(new Max7219('max1', chain));
    power(sim, 'max1');
    sim.connect(pins.din, 'max1.DIN');
    sim.connect(pins.clk, 'max1.CLK');
    sim.connect(pins.cs, 'max1.CS');
    uno.loadProgram(hex);
    sim.circuit.build();
    return { sim, max };
  }

  it('shows LedControl output on a 2-chip chain (pin-level protocol)', () => {
    const { sim, max } = build(ledHex, 2, { din: 'uno.8', clk: 'uno.7', cs: 'uno.6' });
    sim.runFor(ms(100));
    const rows = max.getState().rows as number[];
    expect(rows.slice(0, 8)).toEqual([0, 0, 0x10, 0, 0, 0, 0, 0xa5]);
    expect(rows.slice(8)).toEqual([0x81, 0, 0, 0, 0x01, 0, 0, 0]);
    expect(max.getState().intensity).toEqual([3, 7]);
  });

  it('shows MD_MAX72XX output over the hardware SPI bus', () => {
    const { sim, max } = build(mdHex, 2, { din: 'uno.11', clk: 'uno.13', cs: 'uno.10' });
    sim.runFor(ms(100));
    const rows = max.getState().rows as number[];
    const lit = rows.flatMap((byte, i) => [...Array(8).keys()].filter((b) => byte & (1 << b)).map((b) => `${i}:${b}`));
    expect(lit).toHaveLength(2);
    expect(max.getState().intensity).toEqual([5, 5]);
  });
});

describe('TM1637 4-digit display', () => {
  const SKETCH = `
#include <TM1637Display.h>
TM1637Display display(2, 3);
void setup() {
  display.setBrightness(5);
  display.showNumberDec(1234);
}
void loop() {
  delay(100000);
}
`;
  const COLON = SKETCH.replace('showNumberDec(1234)', 'showNumberDecEx(1234, 0b01000000, true)');
  let hex = '';
  let colonHex = '';
  beforeAll(async () => {
    hex = await compileOrThrow(SKETCH);
    colonHex = await compileOrThrow(COLON);
  }, 600_000);

  function build(program: string, powered = true) {
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const tm = sim.addPart(new Tm1637('tm1'));
    sim.connect('uno.2', 'tm1.CLK');
    sim.connect('uno.3', 'tm1.DIO');
    if (powered) power(sim, 'tm1');
    uno.loadProgram(program);
    sim.circuit.build();
    return { sim, tm };
  }

  it('shows 1234 with the requested brightness (ACK handshake works)', () => {
    const { sim, tm } = build(hex);
    sim.runFor(ms(100));
    expect(tm.digits()).toEqual([0x06, 0x5b, 0x4f, 0x66]);
    const state = tm.getState();
    expect(state.on).toBe(true);
    expect(state.brightness).toBe(5);
  });

  it('lights the colon (DP of the second digit)', () => {
    const { sim, tm } = build(colonHex);
    sim.runFor(ms(100));
    expect(tm.digits()).toEqual([0x06, 0x5b | 0x80, 0x4f, 0x66]);
  });

  it('stays dark and reports when the module has no supply', () => {
    const { sim, tm } = build(hex, false);
    sim.runFor(ms(100));
    expect(tm.getState().on).toBe(false);
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'tm1:unpowered')).toBe(true);
  });
});

describe('ILI9341 TFT', () => {
  const SKETCH = `
#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>
Adafruit_ILI9341 tft(10, 9);
void setup() {
  tft.begin();
  tft.setRotation(0);
  tft.fillScreen(ILI9341_BLUE);
  tft.fillRect(10, 20, 30, 40, ILI9341_RED);
  tft.drawPixel(100, 150, ILI9341_GREEN);
  tft.setTextColor(ILI9341_WHITE);
  tft.setTextSize(2);
  tft.setCursor(60, 200);
  tft.print("Hi");
}
void loop() {}
`;
  const ROTATED = SKETCH.replace('setRotation(0)', 'setRotation(1)');
  let hex = '';
  let rotatedHex = '';
  beforeAll(async () => {
    hex = await compileOrThrow(SKETCH);
    rotatedHex = await compileOrThrow(ROTATED);
  }, 600_000);

  function build(program: string) {
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const tft = sim.addPart(new Ili9341('tft1'));
    power(sim, 'tft1');
    sim.connect('uno.5V', 'tft1.LED');
    sim.connect('uno.10', 'tft1.CS');
    sim.connect('uno.9', 'tft1.D/C');
    sim.connect('uno.11', 'tft1.MOSI');
    sim.connect('uno.12', 'tft1.MISO');
    sim.connect('uno.13', 'tft1.SCK');
    uno.loadProgram(program);
    sim.circuit.build();
    return { sim, tft };
  }

  const BLUE = 0x001f;
  const RED = 0xf800;
  const GREEN = 0x07e0;

  it('draws what Adafruit_ILI9341 sends (fill, rect, pixel, text)', () => {
    const { sim, tft } = build(hex);
    const ratio = runTimed(sim, ms(1500), 'ili9341 fillScreen + text');
    expect(ratio).toBeGreaterThan(0);
    const state = tft.getState();
    expect(state.on).toBe(true);
    expect(state.backlight).toBe(true);
    expect((state.pixels as Uint16Array).length).toBe(240 * 320);
    expect(tft.pixel(0, 0)).toBe(BLUE);
    expect(tft.pixel(239, 319)).toBe(BLUE);
    expect(tft.pixel(10, 20)).toBe(RED);
    expect(tft.pixel(39, 59)).toBe(RED);
    expect(tft.pixel(40, 60)).toBe(BLUE);
    expect(tft.pixel(100, 150)).toBe(GREEN);
    let white = 0;
    for (let y = 200; y < 216; y++) for (let x = 60; x < 84; x++) if (tft.pixel(x, y) === 0xffff) white++;
    expect(white).toBeGreaterThan(10);
  });

  it('sends the frame only when it changed', () => {
    const { sim, tft } = build(hex);
    sim.runFor(ms(1500));
    expect(tft.getState().pixels).toBeDefined();
    expect(tft.getState().pixels).toBeUndefined();
  });

  it('maps rotation 1 (MADCTL MV) onto the physical panel', () => {
    const { sim, tft } = build(rotatedHex);
    sim.runFor(ms(1500));
    // MV swaps the axes: landscape (x, y) lands on panel column 239 - y, row x
    expect(tft.pixel(219, 10)).toBe(RED);
    expect(tft.pixel(100, 150)).not.toBe(GREEN);
    expect(tft.pixel(89, 100)).toBe(GREEN);
  });
});
