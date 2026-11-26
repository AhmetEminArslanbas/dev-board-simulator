import { describe, expect, it } from 'vitest';
import { windowStats } from './PinMeter';
import { levelOfVoltage, type Trace } from './waveform';

/** Square wave: period and high time in ns, 5 V / 0 V. */
function square(periodNs: number, highNs: number, cycles: number): Trace {
  const t: Trace = { times: [], levels: [], volts: [] };
  for (let i = 0; i < cycles; i++) {
    for (const [at, v] of [[i * periodNs, 5], [i * periodNs + highNs, 0]] as const) {
      t.times.push(at);
      t.volts.push(v);
      t.levels.push(levelOfVoltage(v));
    }
  }
  return t;
}

describe('windowStats', () => {
  it('measures frequency, duty and average of a PWM signal', () => {
    const period = 1e9 / 490;
    const s = windowStats(square(period, period / 4, 40), 0, period * 30)!;
    expect(s.freq).toBeCloseTo(490, 0);
    expect(s.duty).toBeCloseTo(0.25, 2);
    expect(s.avg).toBeCloseTo(1.25, 2);
  });

  it('reports a steady level without frequency', () => {
    const t: Trace = { times: [0], levels: [1], volts: [3.3] };
    const s = windowStats(t, 1000, 2000)!;
    expect(s.freq).toBeNull();
    expect(s.avg).toBeCloseTo(3.3);
  });

  it('returns null for a floating pin', () => {
    expect(windowStats({ times: [0], levels: [0], volts: [Number.NaN] }, 0, 100)).toBeNull();
  });
});
