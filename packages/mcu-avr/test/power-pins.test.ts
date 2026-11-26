import { describe, expect, it } from 'vitest';
import { Simulation } from '@sim/core';
import { ARDUINO_NANO, ARDUINO_UNO, AvrBoard, AvrBoardSpec } from '@sim/mcu-avr';
import { Battery, Resistor } from '@sim/parts';

function rig(spec: AvrBoardSpec = ARDUINO_UNO) {
  const sim = new Simulation();
  sim.addPart(new AvrBoard('uno', spec));
  const levels = () => {
    sim.circuit.build();
    return new Map(sim.circuit.getDiagnostics().map((d) => [d.key, d.level]));
  };
  return { sim, levels };
}

function battery(sim: Simulation, volts: number, plus: string, minus: string) {
  sim.addPart(new Battery('bat', volts));
  sim.connect('bat.+', plus);
  sim.connect('bat.-', minus);
}

describe('AVR board power pins', () => {
  it('12 V on a GPIO pin is an error', () => {
    const { sim, levels } = rig();
    battery(sim, 12, 'uno.7', 'uno.GND.1');
    expect(levels().get('uno:7:overvoltage')).toBe('error');
  });

  it('a battery with only + on a GPIO (− left open) is harmless: the pin floats', () => {
    const { sim, levels } = rig();
    sim.addPart(new Battery('bat', 12));
    sim.connect('bat.+', 'uno.7');
    sim.addPart(new Resistor('r', 1000));
    sim.connect('bat.+', 'r.1');
    sim.connect('uno.A0', 'r.2');
    const errors = [...levels()].filter(([, l]) => l !== 'info');
    expect(errors).toEqual([]);
    expect(sim.parts.get('uno')!.pin('7').floating).toBe(true);
    expect(sim.parts.get('uno')!.pin('A0').floating).toBe(true);
  });

  it('VIN accepts 9 V, warns at 15 V, fails at 24 V and on reverse polarity', () => {
    for (const [volts, expected] of [
      [9, undefined],
      [15, 'warning'],
      [24, 'error'],
      [5, 'warning'],
    ] as const) {
      const { sim, levels } = rig();
      battery(sim, volts, 'uno.VIN', 'uno.GND.1');
      expect(levels().get('uno:VIN:power'), `${volts} V`).toBe(expected);
    }
    const { sim, levels } = rig();
    battery(sim, 9, 'uno.GND.1', 'uno.VIN');
    expect(levels().get('uno:VIN:power')).toBe('error');
  });

  it('Nano VIN limit is 15 V', () => {
    const { sim, levels } = rig(ARDUINO_NANO);
    battery(sim, 18, 'uno.VIN', 'uno.GND.1');
    expect(levels().get('uno:VIN:power')).toBe('error');
  });

  it('warns when the 3.3V rail or the 5V USB rail is overloaded', () => {
    const { sim, levels } = rig();
    sim.addPart(new Resistor('r1', 10)); // 330 mA
    sim.connect('uno.3.3V', 'r1.1');
    sim.connect('r1.2', 'uno.GND.1');
    sim.addPart(new Resistor('r2', 5)); // 1 A
    sim.connect('uno.5V', 'r2.1');
    sim.connect('r2.2', 'uno.GND.2');
    const l = levels();
    expect(l.get('uno:3.3V:power')).toBe('warning');
    expect(l.get('uno:5V:power')).toBe('warning');
  });

  it('a normal load raises no power warning', () => {
    const { sim, levels } = rig();
    sim.addPart(new Resistor('r1', 1000));
    sim.connect('uno.5V', 'r1.1');
    sim.connect('r1.2', 'uno.GND.1');
    expect([...levels().keys()].filter((k) => k.includes(':power'))).toEqual([]);
  });
});
