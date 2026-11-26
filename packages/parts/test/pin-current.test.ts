import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Battery, Breadboard, HcSr04, Led, Resistor } from '@sim/parts';

describe('Circuit.pinCurrent', () => {
  it('reports the loop current on passive pins, signed by direction', () => {
    const sim = new Simulation();
    sim.addPart(new Battery('bat', 5));
    sim.addPart(new Resistor('r1', 220));
    sim.addPart(new Led('led1'));
    sim.connect('bat.+', 'r1.1');
    sim.connect('r1.2', 'led1.A');
    sim.connect('led1.C', 'bat.-');
    sim.circuit.build();
    const i = (ref: string) => sim.circuit.pinCurrent(sim.resolvePin(ref));
    const loop = i('bat.+');
    expect(loop).toBeGreaterThan(0.01);
    expect(loop).toBeLessThan(0.016);
    expect(i('r1.1')).toBeCloseTo(-loop, 4); // enters the resistor
    expect(i('r1.2')).toBeCloseTo(loop, 4);
    expect(i('led1.A')).toBeCloseTo(-loop, 4);
    expect(i('led1.C')).toBeCloseTo(loop, 4);
    expect(i('bat.-')).toBeCloseTo(-loop, 4);
  });
});

class Board extends Part {
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('5V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

describe('module supply current', () => {
  const amps = (sim: Simulation, ref: string) => sim.circuit.pinCurrent(sim.resolvePin(ref));

  it('shows the module draw on its VCC/GND and on the board 5V pin', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    sim.addPart(new HcSr04('hc'));
    sim.connect('uno.5V', 'hc.VCC');
    sim.connect('uno.GND', 'hc.GND');
    sim.circuit.build();
    expect(amps(sim, 'hc.VCC')).toBeCloseTo(-0.015, 4);
    expect(amps(sim, 'hc.GND')).toBeCloseTo(0.015, 4);
    expect(amps(sim, 'uno.5V')).toBeCloseTo(0.015, 4);
    expect(amps(sim, 'uno.GND')).toBeCloseTo(-0.015, 4);
  });

  it('draws nothing without a GND return path', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    sim.addPart(new HcSr04('hc'));
    sim.connect('uno.5V', 'hc.VCC');
    sim.circuit.build();
    expect(amps(sim, 'hc.VCC')).toBe(0);
    expect(amps(sim, 'uno.5V')).toBe(0);
  });

  it('is charged to a battery terminal', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    sim.addPart(new Battery('bat', 5));
    sim.addPart(new HcSr04('hc'));
    sim.connect('bat.+', 'hc.VCC');
    sim.connect('bat.-', 'uno.GND');
    sim.connect('hc.GND', 'uno.GND');
    sim.circuit.build();
    expect(amps(sim, 'bat.+')).toBeCloseTo(0.015, 4);
    expect(amps(sim, 'hc.VCC')).toBeCloseTo(-0.015, 4);
    expect(amps(sim, 'uno.5V')).toBe(0);
  });

  it('sums the draw of every module on a breadboard rail', () => {
    const sim = new Simulation();
    sim.addPart(new Board('uno'));
    sim.addPart(new Breadboard('bb'));
    sim.addPart(new HcSr04('a'));
    sim.addPart(new HcSr04('b'));
    sim.connect('uno.5V', 'bb.tp1');
    sim.connect('uno.GND', 'bb.tn1');
    for (const id of ['a', 'b']) {
      sim.connect(`${id}.VCC`, id === 'a' ? 'bb.tp10' : 'bb.tp20');
      sim.connect(`${id}.GND`, id === 'a' ? 'bb.tn10' : 'bb.tn20');
    }
    sim.circuit.build();
    const rail = sim.resolvePin('bb.tp30').net!;
    expect(sim.circuit.netSupplyCurrent(rail)).toBeCloseTo(0.03, 4);
    expect(amps(sim, 'uno.5V')).toBeCloseTo(0.03, 4);
  });
});
