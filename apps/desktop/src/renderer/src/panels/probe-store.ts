import type { StateBus } from '../sim/state-bus';
import { Trace, levelOfVoltage } from './waveform';

const MAX_SAMPLES = 400_000;

/**
 * Collects probe samples for the whole session, independent of whether the analyzer tab is open:
 * a pin that never changes only reports its voltage once, so missing that frame would lose it.
 */
export class ProbeStore {
  readonly traces = new Map<string, Trace>();
  now = 0;

  constructor(bus: StateBus) {
    bus.subscribe((frame) => {
      if (frame.time < this.now) this.traces.clear(); // simulation was rebuilt
      this.now = frame.time;
      for (const [ref, samples] of Object.entries(frame.probes ?? {})) {
        let trace = this.traces.get(ref);
        if (!trace) this.traces.set(ref, (trace = { times: [], levels: [], volts: [] }));
        for (const [t, v] of samples) {
          trace.times.push(t);
          trace.levels.push(levelOfVoltage(v));
          trace.volts.push(v);
        }
        if (trace.times.length > MAX_SAMPLES) {
          const drop = trace.times.length - MAX_SAMPLES;
          trace.times.splice(0, drop);
          trace.levels.splice(0, drop);
          trace.volts.splice(0, drop);
        }
      }
    });
  }

  clear(): void {
    // Keep each channel's current value so the trace continues instead of going blank.
    for (const [ref, trace] of this.traces) {
      const n = trace.times.length;
      this.traces.set(
        ref,
        n ? { times: [this.now], levels: [trace.levels[n - 1]], volts: [trace.volts[n - 1]] } : { times: [], levels: [], volts: [] },
      );
    }
  }
}
