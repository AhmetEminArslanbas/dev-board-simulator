import { expect, it } from 'vitest';
import { ms } from '@sim/core';
import { AvrBoard } from '@sim/mcu-avr';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';
import { compileOrThrow } from './helpers';

it('firmware loaded after the circuit is built still sees levels held by an external pull-up', async () => {
  const project = loadProjectDir('examples/ds18b20-multi');
  const sim = buildSimulation(project);
  loadFirmware(sim, 'uno', await compileOrThrow(project.sketches.uno));
  let serial = '';
  sim.getPart<AvrBoard>('uno').onSerial((b) => (serial += String.fromCharCode(b)));
  sim.runFor(ms(1500));
  expect(serial).toContain('sensor sayisi: 2');
  expect(serial).toContain('T1=21.5 T2=30.0');
});
