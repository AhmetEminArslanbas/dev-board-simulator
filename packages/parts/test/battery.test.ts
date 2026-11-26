import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Battery, Led, Resistor } from '@sim/parts';

class Board extends Part {
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('5V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

describe('battery (floating source)', () => {
  it('only + wired to the board GND: no current, no diagnostics', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    const b = sim.addPart(new Battery('bat', 9));
    sim.connect('bat.+', 'uno.GND');
    sim.circuit.build();
    expect(sim.circuit.getDiagnostics()).toEqual([]);
    expect(b.current).toBeCloseTo(0, 6);
    expect(b.minus.voltage).toBeCloseTo(-9, 3);
  });

  it('only - wired to GND: + floats at the battery voltage', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    const b = sim.addPart(new Battery('bat', 9));
    sim.connect('bat.-', 'uno.GND');
    sim.circuit.build();
    expect(b.plus.voltage).toBeCloseTo(9, 3);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('lights an LED on its own, without any board', () => {
    const sim = new Simulation();
    sim.addPart(new Battery('bat', 9));
    sim.addPart(new Resistor('r1', 470));
    const led = sim.addPart(new Led('led1', 'red'));
    sim.connect('bat.+', 'r1.1');
    sim.connect('r1.2', 'led1.A');
    sim.connect('led1.C', 'bat.-');
    sim.circuit.build();
    expect(led.current * 1000).toBeGreaterThan(10);
    expect(led.burned).toBe(false);
  });

  it('shorted terminals raise an error', () => {
    const sim = new Simulation();
    sim.addPart(new Battery('bat', 9));
    sim.connect('bat.+', 'bat.-');
    sim.circuit.build();
    expect(sim.circuit.getDiagnostics().map((d) => d.key)).toContain('bat:short');
  });

  it('+ to GND and - to 5V is a short across the board supply', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    sim.addPart(new Battery('bat', 9));
    sim.connect('bat.+', 'uno.GND');
    sim.connect('bat.-', 'uno.5V');
    sim.circuit.build();
    expect(sim.circuit.getDiagnostics().some((d) => d.level === 'error')).toBe(true);
  });
});