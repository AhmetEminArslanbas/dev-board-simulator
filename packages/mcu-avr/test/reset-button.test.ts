import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { compileOrThrow } from './helpers';

const SKETCH = `
void setup() {
  Serial.begin(115200);
  Serial.print('S');
}
void loop() {}
`;

describe('on-board RESET button', () => {
  it('holds the MCU while pressed and restarts the sketch on release', async () => {
    const hex = await compileOrThrow(SKETCH);
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    let out = '';
    uno.onSerial((byte) => (out += String.fromCharCode(byte)));
    uno.loadProgram(hex);

    sim.runFor(ms(200));
    expect(out).toBe('S');

    uno.handleInput('press');
    sim.runFor(ms(200));
    expect(out).toBe('S');

    uno.handleInput('release');
    sim.runFor(ms(200));
    expect(out).toBe('SS');
  });
});
