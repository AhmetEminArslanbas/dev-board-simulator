import { describe, expect, it } from 'vitest';
import { Trace, lastEdge, levelAt, levelOfVoltage, voltAt, voltStats, waveStats } from './waveform';

/** 490 Hz PWM (like analogWrite on Uno pin 9) between 0 V and 5 V, high first at t=0. */
function pwm(periodNs: number, duty: number, cycles: number): Trace {
  const t: Trace = { times: [], levels: [], volts: [] };
  for (let i = 0; i < cycles; i++) {
    t.times.push(i * periodNs, i * periodNs + duty * periodNs);
    t.levels.push(1, 0);
    t.volts.push(5, 0);
  }
  return t;
}

describe('waveform statistics', () => {
  const period = 1e9 / 490;
  const trace = pwm(period, 0.25, 100);

  it('measures frequency, duty and pulse widths', () => {
    const s = waveStats(trace, 10 * period, 60 * period);
    expect(s.frequency).toBeCloseTo(490, 3);
    expect(s.duty).toBeCloseTo(0.25, 3);
    expect(s.highWidth).toBeCloseTo(0.25 * period, 0);
    expect(s.lowWidth).toBeCloseTo(0.75 * period, 0);
  });

  it('reads the level and voltage at any time', () => {
    expect(levelAt(trace, -1)).toBe(-1);
    expect(levelAt(trace, 0.1 * period)).toBe(1);
    expect(levelAt(trace, 0.5 * period)).toBe(0);
    expect(voltAt(trace, 0.1 * period)).toBe(5);
    expect(voltAt(trace, -1)).toBeNaN();
  });

  it('a constant signal has no frequency', () => {
    const s = waveStats({ times: [0], levels: [1], volts: [5] }, 0, 1e6);
    expect(s.frequency).toBeNull();
    expect(s.duty).toBe(1);
  });

  it('averages the voltage like a multimeter would', () => {
    const v = voltStats(trace, 10 * period, 60 * period)!;
    expect(v.min).toBe(0);
    expect(v.max).toBe(5);
    expect(v.avg).toBeCloseTo(1.25, 3);
  });

  it('finds the latest trigger edge before a time', () => {
    expect(lastEdge(trace, 'rising', 0, 10.5 * period)).toBeCloseTo(10 * period, 3);
    expect(lastEdge(trace, 'falling', 0, 10.5 * period)).toBeCloseTo(10.25 * period, 3);
    expect(lastEdge(trace, 'rising', 10.1 * period, 10.9 * period)).toBeNull();
  });

  it('uses 5 V CMOS thresholds', () => {
    expect([0, 1.4, 2.2, 3.3, 5, Number.NaN].map(levelOfVoltage)).toEqual([0, 0, 2, 1, 1, 2]);
  });
});
