import { describe, expect, it } from 'vitest';
import { Simulation, ms, NS_PER_MS } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Led, Resistor } from '@sim/parts';
import { compileOrThrow } from './helpers';

const BLINK = `
void setup() {
  Serial.begin(115200);
  pinMode(13, OUTPUT);
  Serial.println("hello");
}
void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
  Serial.println(millis());
}
`;

describe('Arduino Uno running a compiled sketch', () => {
  it('blinks pin 13 with 500 ms timing and prints over serial', async () => {
    const hex = await compileOrThrow(BLINK);
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const led = sim.addPart(new Led('led', 'red'));
    sim.addPart(new Resistor('r', 220));
    sim.connect('uno.13', 'r.1');
    sim.connect('r.2', 'led.A');
    sim.connect('led.C', 'uno.GND.1');
    uno.loadProgram(hex);

    let serial = '';
    uno.onSerial((b) => (serial += String.fromCharCode(b)));
    const edges: { t: number; high: boolean }[] = [];
    uno.pin('13').onChange((p) => edges.push({ t: sim.now, high: p.voltage > 2.5 }));

    const started = performance.now();
    sim.runFor(ms(2100));
    const wallMs = performance.now() - started;

    expect(serial.startsWith('hello\r\n')).toBe(true);
    // millis() advances in 1.024 ms timer0 ticks with fractional catch-up, so ~999/1000 like real hardware.
    expect(serial).toMatch(/\r\n(999|1000|1001)\r\n/);
    const rising = edges.filter((e) => e.high).map((e) => e.t / NS_PER_MS);
    expect(rising.length).toBeGreaterThanOrEqual(2);
    expect(rising[1] - rising[0]).toBeGreaterThan(999);
    expect(rising[1] - rising[0]).toBeLessThan(1002);
    expect(led.current * 1000).toBeGreaterThan(10);
    expect(led.burned).toBe(false);
    console.log(`2.1 s simulated in ${wallMs.toFixed(0)} ms wall (${((2100 / wallMs) * 100).toFixed(0)}% realtime); serial=${JSON.stringify(serial)}`);
  });
});
