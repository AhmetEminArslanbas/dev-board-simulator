import { describe, expect, it } from 'vitest';
import { Simulation, ms, NS_PER_MS } from '@sim/core';
import { ARDUINO_MEGA, AvrBoard } from '@sim/mcu-avr';
import { LcdI2c, Potentiometer } from '@sim/parts';
import { compileOrThrow } from './helpers';

const FQBN = 'arduino:avr:mega';

function boot(hex: string) {
  const sim = new Simulation();
  const mega = sim.addPart(new AvrBoard('mega', ARDUINO_MEGA));
  mega.loadProgram(hex);
  let serial = '';
  mega.onSerial((b) => (serial += String.fromCharCode(b)));
  return { sim, mega, serial: () => serial };
}

describe('Arduino Mega 2560 running a compiled sketch', () => {
  it('blinks pin 13 (PB7), prints over Serial and keeps millis() accurate', async () => {
    const hex = await compileOrThrow(
      `void setup() { Serial.begin(115200); pinMode(13, OUTPUT); Serial.println("hello"); }
       void loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); Serial.println(millis()); }`,
      FQBN,
    );
    const { sim, mega, serial } = boot(hex);
    const rising: number[] = [];
    mega.pin('13').onChange((p) => p.voltage > 2.5 && rising.push(sim.now / NS_PER_MS));
    sim.runFor(ms(2100));
    expect(serial().startsWith('hello\r\n')).toBe(true);
    expect(serial()).toMatch(/\r\n(999|1000|1001)\r\n/);
    expect(rising.length).toBeGreaterThanOrEqual(2);
    expect(rising[1] - rising[0]).toBeGreaterThan(999);
    expect(rising[1] - rising[0]).toBeLessThan(1002);
  });

  it('receives its own Serial1 transmission through a TX1 -> RX1 wire (pins 18/19)', async () => {
    const hex = await compileOrThrow(
      `void setup() { Serial.begin(115200); Serial1.begin(9600); Serial1.print("ping"); }
       void loop() { while (Serial1.available()) Serial.write(Serial1.read()); }`,
      FQBN,
    );
    const { sim, mega, serial } = boot(hex);
    sim.connect('mega.18', 'mega.19');
    // Wire added after loadProgram: reboot so setup() runs with the loopback in place.
    mega.reset();
    sim.runFor(ms(100));
    expect(serial()).toBe('ping');
  });

  it('reads analog inputs A8-A15 through ADCSRB.MUX5', async () => {
    const hex = await compileOrThrow(
      `void setup() { Serial.begin(115200); }
       void loop() { Serial.print(analogRead(A8)); Serial.print(','); Serial.print(analogRead(A15)); Serial.println(); delay(50); }`,
      FQBN,
    );
    const sim = new Simulation();
    const mega = sim.addPart(new AvrBoard('mega', ARDUINO_MEGA));
    const pot = sim.addPart(new Potentiometer('pot', 10_000, 0.25));
    const pot2 = sim.addPart(new Potentiometer('pot2', 10_000, 0.75));
    sim.connect('pot.VCC', 'mega.5V');
    sim.connect('pot.GND', 'mega.GND.1');
    sim.connect('pot.SIG', 'mega.A8');
    sim.connect('pot2.VCC', 'mega.5V');
    sim.connect('pot2.GND', 'mega.GND.1');
    sim.connect('pot2.SIG', 'mega.A15');
    mega.loadProgram(hex);
    let out = '';
    mega.onSerial((b) => (out += String.fromCharCode(b)));
    sim.runFor(ms(300));
    const [a8, a15] = out.trim().split(/\r?\n/).pop()!.split(',').map(Number);
    expect(pot.value).toBe(0.25);
    expect(pot2.value).toBe(0.75);
    expect(Math.abs(a8 - 256)).toBeLessThan(12);
    expect(Math.abs(a15 - 768)).toBeLessThan(12);
  });

  it('generates analogWrite PWM on pin 44 (timer5, OC5C) at ~490 Hz', async () => {
    const hex = await compileOrThrow(`void setup() { pinMode(44, OUTPUT); analogWrite(44, 64); } void loop() {}`, FQBN);
    const { sim, mega } = boot(hex);
    const edges: { t: number; high: boolean }[] = [];
    mega.pin('44').onChange((p) => edges.push({ t: sim.now, high: p.voltage > 2.5 }));
    sim.runFor(ms(100));
    const rises = edges.filter((e) => e.high).map((e) => e.t);
    expect(rises.length).toBeGreaterThan(30);
    const period = (rises[rises.length - 1] - rises[1]) / (rises.length - 2);
    expect(1e9 / period).toBeGreaterThan(470);
    expect(1e9 / period).toBeLessThan(510);
    let highNs = 0;
    for (let i = 1; i < edges.length - 1; i++) if (edges[i].high) highNs += edges[i + 1].t - edges[i].t;
    const duty = highNs / (edges[edges.length - 2].t - edges[1].t);
    expect(duty).toBeGreaterThan(0.22);
    expect(duty).toBeLessThan(0.28);
  });

  it('drives an I2C LCD on SDA 20 / SCL 21', async () => {
    const hex = await compileOrThrow(
      `#include <Wire.h>
       #include <LiquidCrystal_I2C.h>
       LiquidCrystal_I2C lcd(0x27, 16, 2);
       void setup() { lcd.init(); lcd.backlight(); lcd.setCursor(2, 0); lcd.print("Mega OK"); }
       void loop() {}`,
      FQBN,
    );
    const sim = new Simulation();
    const mega = sim.addPart(new AvrBoard('mega', ARDUINO_MEGA));
    const lcd = sim.addPart(new LcdI2c('lcd1'));
    sim.connect('mega.20', 'lcd1.SDA');
    sim.connect('mega.21', 'lcd1.SCL');
    sim.connect('mega.GND.1', 'lcd1.GND');
    sim.connect('mega.5V', 'lcd1.VCC');
    mega.loadProgram(hex);
    sim.runFor(ms(1500));
    const chars = lcd.getState().characters as number[];
    expect(String.fromCharCode(...chars.slice(0, 16))).toBe('  Mega OK       ');
  });
});
