import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { compileOrThrow } from './helpers';

// HardwareSerial::begin() writes UCSRA; a second begin() must not lose the read-only UDRE flag.
const SKETCH = `
void setup() {
  Serial.begin(115200);
  Serial.begin(115200, SERIAL_8E2);
  for (int i = 0; i < 100; i++) Serial.print('x');
  Serial.print('!');
}
void loop() {}
`;

describe('Serial.begin() called twice', () => {
  it('keeps transmitting', async () => {
    const hex = await compileOrThrow(SKETCH);
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    let out = '';
    uno.onSerial((byte) => (out += String.fromCharCode(byte)));
    uno.loadProgram(hex);
    sim.runFor(ms(100));
    expect(out).toBe('x'.repeat(100) + '!');
  });
});
