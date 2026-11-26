import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';
import { compileOrThrow } from './helpers';

function edgeCounter(sim: Simulation, ref: string): { edges: number; low: number } {
  const pin = sim.resolvePin(ref);
  const counter = { edges: 0, low: 0 };
  let last = pin.traceVoltage;
  pin.onTrace((p) => {
    const v = p.traceVoltage;
    if (Math.abs(v - last) < 0.01) return;
    if (v < 0.5) counter.low++;
    last = v;
    counter.edges++;
  });
  return counter;
}

describe('bus wire-level trace (probe)', () => {
  it('lcd-i2c example: probed SDA/SCL show START, address, data and STOP edges', async () => {
    const project = loadProjectDir('examples/lcd-i2c');
    const sim = buildSimulation(project);
    loadFirmware(sim, 'uno', await compileOrThrow(project.sketches.uno));
    const sda = edgeCounter(sim, 'uno.A4');
    const scl = edgeCounter(sim, 'uno.A5');
    sim.runFor(ms(1500));
    expect(sda.edges).toBeGreaterThan(100);
    expect(scl.edges).toBeGreaterThan(200);
    expect(sda.low).toBeGreaterThan(0);
  }, 120_000);

  it('unprobed pins get no synthetic edges', async () => {
    const project = loadProjectDir('examples/lcd-i2c');
    const sim = buildSimulation(project);
    loadFirmware(sim, 'uno', await compileOrThrow(project.sketches.uno));
    sim.runFor(ms(1200));
    expect(sim.resolvePin('uno.A4').traceVoltage).toBe(sim.resolvePin('uno.A4').voltage);
    expect(sim.resolvePin('uno.A4').traced).toBe(false);
  }, 120_000);
});
