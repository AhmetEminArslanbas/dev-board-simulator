import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { compileOrThrow } from './helpers';

const SKETCH = `
void setup() {
  Serial.begin(115200);
}
void loop() {
  delay(1000);
  Serial.print('x');
}
`;

describe('on-board TX/RX activity LEDs', () => {
  it('reports txActive and rxActive only shortly after serial traffic', async () => {
    const hex = await compileOrThrow(SKETCH);
    const sim = new Simulation();
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    uno.loadProgram(hex);

    sim.runFor(ms(500));
    expect(uno.getState()).toMatchObject({ txActive: false, rxActive: false });

    sim.runFor(ms(510));
    expect(uno.getState().txActive).toBe(true);

    sim.runFor(ms(100));
    expect(uno.getState().txActive).toBe(false);

    uno.serialWrite('a');
    expect(uno.getState().rxActive).toBe(true);
    sim.runFor(ms(100));
    expect(uno.getState().rxActive).toBe(false);
  });
});
