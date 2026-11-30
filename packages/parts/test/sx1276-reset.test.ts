import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Sx1276 } from '@sim/parts';

class Board extends Part {
  readonly rst = this.addPin('RST');
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('3V3').drive(3.3, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

describe('SX1276 reset', () => {
  it('drives DIO0 low again after RST is released', () => {
    const sim = new Simulation();
    const board = sim.addPart(new Board('uno'));
    const chip = sim.addPart(new Sx1276('lora'));
    sim.connect('lora.3.3V', 'uno.3V3');
    sim.connect('lora.GND', 'uno.GND');
    sim.connect('lora.RST', 'uno.RST');
    board.rst.drive(3.3);
    sim.circuit.build();
    sim.runFor(1_000_000);
    board.rst.drive(0);
    sim.runFor(1_000_000);
    expect(chip.dio0.floating).toBe(true);
    board.rst.drive(3.3);
    sim.runFor(1_000_000);
    expect(chip.dio0.floating).toBe(false);
    expect(chip.dio0.voltage).toBeLessThan(0.5);
  });
});