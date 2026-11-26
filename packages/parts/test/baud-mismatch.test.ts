import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation, UartTx, ms } from '@sim/core';
import { Hc05 } from '@sim/parts';

class Supply extends Part {
  constructor() {
    super('ps', 'supply');
    this.addPin('V').drive(5, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

class Rig extends Part {
  constructor() {
    super('mcu', 'rig');
    this.addPin('TX');
  }
}

function sendFromMcu(baud: number, text: string): Simulation {
  const sim = new Simulation();
  const bt = new Hc05('bt');
  const rig = new Rig();
  [new Supply(), bt, rig].forEach((p) => sim.addPart(p));
  sim.connect('ps.V', 'bt.VCC');
  sim.connect('ps.GND', 'bt.GND');
  sim.connect('mcu.TX', 'bt.RXD');
  sim.circuit.build();
  sim.runFor(ms(50));
  const tx = new UartTx(sim, rig.pin('TX'), baud);
  tx.idle();
  for (const ch of text) tx.send(ch.charCodeAt(0));
  sim.runFor(ms(200));
  return sim;
}

const mismatches = (sim: Simulation) => sim.circuit.getDiagnostics().filter((d) => d.key.endsWith(':baud-mismatch'));

describe('baud mismatch warning', () => {
  it('warns when the host sends slower than the module listens (a fast sender yields undetectable garbage bytes)', () => {
    const [warning] = mismatches(sendFromMcu(4800, 'Merhaba dunya'));
    expect(warning).toBeDefined();
    expect(warning.key).toBe('bt.RXD:baud-mismatch');
    expect(warning.partId).toBe('bt');
    expect(warning.message).toContain('9600');
    expect(warning.hint).toContain('Serial.begin');
  });

  it('stays quiet when both sides use the same baud', () => {
    expect(mismatches(sendFromMcu(9600, 'Merhaba dunya'))).toEqual([]);
  });

  it('stays quiet while the line is idle', () => {
    expect(mismatches(sendFromMcu(9600, ''))).toEqual([]);
  });
});
