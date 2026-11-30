import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Led, Resistor } from '@sim/parts';

class Board extends Part {
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('5V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

function keys(wire: (sim: Simulation) => void): string[] {
  const sim = new Simulation();
  sim.addPart(new Board('uno'));
  sim.addPart(new Resistor('r1', 220));
  sim.addPart(new Led('led1'));
  wire(sim);
  sim.circuit.build();
  sim.runFor(1_000_000);
  return sim.circuit.getDiagnostics().map((d) => d.key);
}

describe('LED open leg warning', () => {
  it('cathode dangling warns', () => {
    expect(keys((s) => (s.connect('uno.5V', 'r1.1'), s.connect('r1.2', 'led1.A')))).toContain('led1:open');
  });

  it('anode dangling warns', () => {
    expect(keys((s) => s.connect('led1.C', 'uno.GND'))).toContain('led1:open');
  });

  it('fully wired or fully unwired LED stays silent', () => {
    expect(keys((s) => (s.connect('uno.5V', 'r1.1'), s.connect('r1.2', 'led1.A'), s.connect('led1.C', 'uno.GND')))).not.toContain('led1:open');
    expect(keys(() => {})).not.toContain('led1:open');
  });
});