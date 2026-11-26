import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { PushButton } from '@sim/parts';
import { compileOrThrow } from './helpers';

const countChanges = (mode: string) => `
void setup() {
  Serial.begin(115200);
  pinMode(2, ${mode});
}
void loop() {
  static int last = digitalRead(2);
  static long changes = 0;
  int v = digitalRead(2);
  if (v != last) { changes++; last = v; }
  if (millis() >= 1000) { Serial.print("changes="); Serial.println(changes); while (true) {} }
}
`;

async function runButtonSketch(mode: string) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  sim.addPart(new PushButton('btn'));
  sim.connect('uno.2', 'btn.1.l');
  sim.connect('btn.2.r', 'uno.GND.1');
  uno.loadProgram(await compileOrThrow(countChanges(mode)));
  let serial = '';
  uno.onSerial((b) => (serial += String.fromCharCode(b)));
  sim.runFor(ms(1100));
  return { serial, diagnostics: sim.circuit.getDiagnostics() };
}

describe('electrical realism', () => {
  it('a wired but undriven INPUT pin reads random noise and is reported', async () => {
    const { serial, diagnostics } = await runButtonSketch('INPUT');
    const changes = Number(/changes=(\d+)/.exec(serial)?.[1]);
    expect(changes).toBeGreaterThan(20);
    expect(diagnostics.some((d) => d.key === 'uno:2:floating')).toBe(true);
  });

  it('INPUT_PULLUP keeps the same pin stable', async () => {
    const { serial, diagnostics } = await runButtonSketch('INPUT_PULLUP');
    expect(serial).toContain('changes=0');
    expect(diagnostics.some((d) => d.key.endsWith(':floating'))).toBe(false);
  });

  it('wiring 5V straight to GND is reported as a short circuit', () => {
    const sim = new Simulation();
    sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    sim.connect('uno.5V', 'uno.GND.1');
    sim.circuit.build();
    const short = sim.circuit.getDiagnostics().find((d) => d.key.startsWith('short:'));
    expect(short?.level).toBe('error');
    expect(short?.message).toContain('uno.5V');
    expect(short?.message).toContain('uno.GND');
    expect(short?.hint).toBeTruthy();
  });
});
