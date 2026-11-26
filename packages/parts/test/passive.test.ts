import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation, ms } from '@sim/core';
import { Led, Potentiometer, PushButton, Resistor } from '@sim/parts';

class Supply extends Part {
  constructor(id: string, volts: number) {
    super(id, 'supply');
    this.addPin('V').drive(volts, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

class Probe extends Part {
  readonly input = this.addPin('IN');
  constructor(id: string) {
    super(id, 'probe');
  }
}

describe('circuit solver with passive parts', () => {
  it('LED with 220R series resistor draws ~14 mA', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    const r = sim.addPart(new Resistor('r1', 220));
    const led = sim.addPart(new Led('led1', 'red'));
    sim.connect('ps.V', 'r1.1');
    sim.connect('r1.2', 'led1.A');
    sim.connect('led1.C', 'ps.GND');
    sim.circuit.build();
    expect(led.current * 1000).toBeCloseTo((5 - 1.8) / 230 * 1000, 1);
    expect(led.burned).toBe(false);
    expect(r.element.current).toBeCloseTo(led.current, 6);
  });

  it('reverse-biased LED does not conduct', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    sim.addPart(new Resistor('r1', 220));
    const led = sim.addPart(new Led('led1', 'green'));
    sim.connect('ps.V', 'r1.1');
    sim.connect('r1.2', 'led1.C');
    sim.connect('led1.A', 'ps.GND');
    sim.circuit.build();
    expect(led.current).toBe(0);
  });

  it('LED straight across the 5V rail burns and reports an error', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    const led = sim.addPart(new Led('led1', 'red'));
    sim.connect('ps.V', 'led1.A');
    sim.connect('led1.C', 'ps.GND');
    sim.circuit.build();
    expect(led.burned).toBe(true);
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'led1:burned')).toBe(true);
  });

  it('potentiometer divides the supply voltage', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    const pot = sim.addPart(new Potentiometer('pot', 10_000, 0.25));
    const probe = sim.addPart(new Probe('probe'));
    sim.connect('ps.V', 'pot.VCC');
    sim.connect('ps.GND', 'pot.GND');
    sim.connect('pot.SIG', 'probe.IN');
    sim.circuit.build();
    expect(probe.input.voltage).toBeCloseTo(1.25, 2);
    pot.setValue(0.8);
    expect(probe.input.voltage).toBeCloseTo(4.0, 2);
  });

  it('unconnected input is floating; button with pull-up reads high then low (after bounce)', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    const button = sim.addPart(new PushButton('btn'));
    const probe = sim.addPart(new Probe('probe'));
    sim.circuit.build();
    expect(probe.input.floating).toBe(true);

    sim.addPart(new Resistor('pullup', 10_000));
    sim.connect('ps.V', 'pullup.1');
    sim.connect('pullup.2', 'probe.IN');
    sim.connect('probe.IN', 'btn.1.l');
    sim.connect('btn.2.r', 'ps.GND');
    sim.circuit.build();
    expect(probe.input.voltage).toBeCloseTo(5, 3);

    const levels: number[] = [];
    probe.input.onChange((p) => levels.push(p.voltage));
    button.press();
    sim.runFor(ms(10));
    expect(probe.input.voltage).toBeLessThan(0.01);
    expect(levels.length).toBeGreaterThan(1); // bounced
  });

  it('warns when a resistor dissipates more than 1/4 W', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    sim.addPart(new Resistor('r1', 47));
    sim.connect('ps.V', 'r1.1');
    sim.connect('r1.2', 'ps.GND');
    sim.circuit.build();
    const d = sim.circuit.getDiagnostics().find((x) => x.key === 'r1:overpower');
    expect(d?.level).toBe('error');
    expect(d?.partId).toBe('r1');
  });

  it('hints that a LED is reversed', () => {
    const sim = new Simulation();
    sim.addPart(new Supply('ps', 5));
    sim.addPart(new Resistor('r1', 220));
    sim.addPart(new Led('led1'));
    sim.connect('ps.V', 'r1.1');
    sim.connect('r1.2', 'led1.C');
    sim.connect('led1.A', 'ps.GND');
    sim.circuit.build();
    expect(sim.circuit.getDiagnostics().find((x) => x.key === 'led1:reversed')?.hint).toContain('anot');
  });
});
