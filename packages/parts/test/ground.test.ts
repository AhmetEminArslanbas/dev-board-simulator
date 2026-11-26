import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation } from '@sim/core';
import { Led, Resistor } from '@sim/parts';

class Board extends Part {
  readonly tx = this.addPin('TX');
  readonly rx = this.addPin('RX');
  constructor(id: string) {
    super(id, 'supply');
    this.addPin('5V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

function twoBoards(commonGround: boolean) {
  const sim = new Simulation();
  const a = sim.addPart(new Board('a'));
  const b = sim.addPart(new Board('b'));
  b.rx.drive(5, 20_000); // input pull-up
  sim.connect('a.TX', 'b.RX');
  if (commonGround) sim.connect('a.GND', 'b.GND');
  sim.circuit.build();
  return { sim, a, b };
}

describe('ground groups (boards with separate supplies)', () => {
  it('TX -> RX without a common GND: the receiver only sees its own pull-up', () => {
    const { sim, a, b } = twoBoards(false);
    a.tx.drive(0);
    expect(b.rx.isHigh()).toBe(true);
    expect(a.tx.voltage).toBeCloseTo(0, 3);
    expect(sim.circuit.sameGround(a.tx, b.rx)).toBe(false);
    const d = sim.circuit.getDiagnostics().find((x) => x.key.startsWith('ground:'));
    expect(d?.level).toBe('warning');
    expect(d?.message).toContain('GND ortak değil');
  });

  it('TX -> RX with GND tied: the receiver follows the transmitter, no warning', () => {
    const { sim, a, b } = twoBoards(true);
    a.tx.drive(0);
    expect(b.rx.isHigh()).toBe(false);
    a.tx.drive(5);
    expect(b.rx.isHigh()).toBe(true);
    expect(sim.circuit.sameGround(a.tx, b.rx)).toBe(true);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('an LED from one board to the other board GND stays dark (no return path)', () => {
    const sim = new Simulation();
    const a = sim.addPart(new Board('a'));
    sim.addPart(new Board('b'));
    sim.addPart(new Resistor('r1', 220));
    const led = sim.addPart(new Led('led1', 'red'));
    sim.connect('a.TX', 'r1.1');
    sim.connect('r1.2', 'led1.A');
    sim.connect('led1.C', 'b.GND');
    sim.circuit.build();
    a.tx.drive(5);
    expect(led.current).toBeCloseTo(0, 6);
  });

  it('a module powered by board A is invisible to board B without a common GND', () => {
    const sim = new Simulation();
    sim.addPart(new Board('a'));
    const b = sim.addPart(new Board('b'));
    sim.addPart(new Resistor('r1', 10_000));
    // Voltage divider fed by A: the midpoint is wired to B's input (no pull-up).
    sim.addPart(new Resistor('r2', 10_000));
    sim.connect('a.5V', 'r1.1');
    sim.connect('r1.2', 'r2.1');
    sim.connect('r2.2', 'a.GND');
    sim.connect('r1.2', 'b.RX');
    sim.circuit.build();
    expect(b.rx.floating).toBe(true);
    sim.connect('a.GND', 'b.GND');
    sim.circuit.build();
    expect(b.rx.voltage).toBeCloseTo(2.5, 2);
  });

  it('a single board is unaffected', () => {
    const sim = new Simulation();
    const a = sim.addPart(new Board('a'));
    sim.connect('a.TX', 'a.RX');
    sim.circuit.build();
    a.tx.drive(5);
    expect(a.rx.voltage).toBeCloseTo(5, 3);
    expect(a.tx.group).toBe(0);
  });
});
