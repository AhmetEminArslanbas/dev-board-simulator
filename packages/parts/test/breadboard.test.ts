import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Breadboard, Led, Resistor } from '@sim/parts';

class Supply extends Part {
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

describe('breadboard', () => {
  it('has 830 holes', () => {
    expect(new Breadboard('bb').pins.size).toBe(830);
  });

  it('joins a–e of one column and the rail, but not the two halves or neighbours', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps'));
    sim.addPart(new Breadboard('bb'));
    sim.connect('ps.V', 'bb.a5');
    sim.connect('ps.GND', 'bb.tn1');
    sim.circuit.build();
    expect(sim.getPart('bb').pin('e5').voltage).toBeCloseTo(5, 1);
    expect(sim.getPart('bb').pin('f5').floating).toBe(true);
    expect(sim.getPart('bb').pin('a6').floating).toBe(true);
    expect(sim.getPart('bb').pin('tn50').voltage).toBeCloseTo(0, 1);
  });

  it('powers an LED + resistor plugged into columns', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps'));
    sim.addPart(new Breadboard('bb'));
    sim.addPart(new Resistor('r1', 220));
    const led = sim.addPart(new Led('led1', 'red'));
    sim.connect('ps.V', 'bb.a1');
    sim.connect('r1.1', 'bb.b1');
    sim.connect('r1.2', 'bb.c10');
    sim.connect('led1.A', 'bb.d10');
    sim.connect('led1.C', 'bb.tn7');
    sim.connect('ps.GND', 'bb.tn40');
    sim.circuit.build();
    expect(led.current * 1000).toBeGreaterThan(10);
  });
});
