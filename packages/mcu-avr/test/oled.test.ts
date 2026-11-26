import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Ssd1306 } from '@sim/parts';
import { compileOrThrow } from './helpers';

const SKETCH = `
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.drawPixel(10, 10, WHITE);
  display.setTextSize(1);
  display.setTextColor(WHITE);
  display.setCursor(0, 20);
  display.print("Hi");
  display.display();
}
void loop() {}
`;

let hex = '';
beforeAll(async () => {
  hex = await compileOrThrow(SKETCH);
}, 240_000);

function build(powered = true) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  const oled = sim.addPart(new Ssd1306('oled1'));
  sim.connect('uno.A4', 'oled1.DATA');
  sim.connect('uno.A5', 'oled1.CLK');
  sim.connect('uno.GND.1', 'oled1.GND');
  if (powered) sim.connect('uno.5V', 'oled1.VIN');
  uno.loadProgram(hex);
  sim.circuit.build();
  return { sim, oled };
}

const litIn = (oled: Ssd1306, x0: number, y0: number, w: number, h: number): number => {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (oled.pixel(x, y)) n++;
  return n;
};

describe('SSD1306 OLED over I2C', () => {
  it('shows what Adafruit_SSD1306 draws (pixel and text)', () => {
    const { sim, oled } = build();
    sim.runFor(ms(2000));
    const state = oled.getState();
    expect(state.on).toBe(true);
    expect((state.pixels as Uint8Array).length).toBe(1024);
    expect(oled.pixel(10, 10)).toBe(true);
    expect(oled.pixel(11, 10)).toBe(false);
    expect(oled.pixel(10, 11)).toBe(false);
    expect(litIn(oled, 0, 20, 12, 8)).toBeGreaterThan(8);
    expect(litIn(oled, 40, 40, 20, 10)).toBe(0);
    // the page-major bitmap agrees with pixel(): (10, 10) is page 1, bit 2
    expect(((state.pixels as Uint8Array)[128 + 10] >> 2) & 1).toBe(1);
  });

  it('stays dark and reports when the module has no supply', () => {
    const { sim, oled } = build(false);
    sim.runFor(ms(500));
    expect(oled.getState().on).toBe(false);
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'oled1:unpowered')).toBe(true);
  });
});
