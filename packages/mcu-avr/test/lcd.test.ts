import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { LcdI2c } from '@sim/parts';
import { compileOrThrow } from './helpers';

// The library's own HelloWorld example, plus a counter on the second line.
const HELLO = `
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(3, 0);
  lcd.print("Hello, world!");
}
void loop() {
  lcd.setCursor(0, 1);
  lcd.print("t=");
  lcd.print(millis() / 1000);
  delay(100);
}
`;

const text = (lcd: LcdI2c) => {
  const chars = lcd.getState().characters as number[];
  return [0, 1].map((row) => String.fromCharCode(...chars.slice(row * 16, row * 16 + 16)));
};

function build(hex: string, wired = true) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  const lcd = sim.addPart(new LcdI2c('lcd1'));
  sim.connect('uno.A4', 'lcd1.SDA');
  sim.connect('uno.A5', 'lcd1.SCL');
  sim.connect('uno.GND.1', 'lcd1.GND');
  if (wired) sim.connect('uno.5V', 'lcd1.VCC');
  uno.loadProgram(hex);
  return { sim, lcd };
}

describe('LCD 1602 over I2C (PCF8574 + HD44780)', () => {
  it('runs the LiquidCrystal_I2C HelloWorld example', async () => {
    const { sim, lcd } = build(await compileOrThrow(HELLO));
    sim.runFor(ms(2300));
    const [line0, line1] = text(lcd);
    expect(line0).toBe('   Hello, world!');
    expect(line1.startsWith('t=2')).toBe(true);
    expect(lcd.getState().backlight).toBe(true);
    expect(lcd.lcd.droppedWhileBusy).toBe(0);
  });

  it('stores createChar() glyphs in CGRAM and shows them as character codes 0-7', async () => {
    const hex = await compileOrThrow(`
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);
byte heart[8] = {0b00000, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0b00000, 0b00000};
byte arrow[8] = {0b10000, 0b11000, 0b11100, 0b11110, 0b11100, 0b11000, 0b10000, 0b00000};
void setup() {
  lcd.init();
  lcd.backlight();
  lcd.createChar(0, heart);
  lcd.createChar(3, arrow);
  lcd.setCursor(0, 0);
  lcd.write((uint8_t)0);
  lcd.write((uint8_t)3);
}
void loop() {}`);
    const { sim, lcd } = build(hex);
    sim.runFor(ms(2000));
    const state = lcd.getState();
    expect((state.characters as number[]).slice(0, 2)).toEqual([0, 3]);
    expect((state.cgram as number[]).slice(0, 8)).toEqual([0, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0, 0]);
    expect((state.cgram as number[]).slice(24, 32)).toEqual([0b10000, 0b11000, 0b11100, 0b11110, 0b11100, 0b11000, 0b10000, 0]);
  });

  it('stays blank and reports when VCC is not connected', async () => {
    const { sim, lcd } = build(await compileOrThrow(HELLO), false);
    sim.runFor(ms(500));
    expect(lcd.getState().characters).toEqual([]);
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'lcd1:unpowered')).toBe(true);
  });
});
