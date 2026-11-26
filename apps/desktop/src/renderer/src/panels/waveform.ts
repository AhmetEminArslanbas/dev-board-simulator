/**
 * A recorded channel: changes at increasing times (ns). `levels` is the logic view (0, 1, 2 = floating or
 * undefined), `volts` the analog value (NaN = floating) at the same instants.
 */
export interface Trace {
  times: number[];
  levels: number[];
  volts: number[];
}

/** 5 V CMOS input thresholds of the ATmega328P (VIH 0.6·Vcc, VIL 0.3·Vcc). */
export function levelOfVoltage(v: number): number {
  if (Number.isNaN(v)) return 2;
  if (v >= 3) return 1;
  if (v <= 1.5) return 0;
  return 2;
}

export type TriggerEdge = 'rising' | 'falling';

/** Time of the most recent `edge` in (from, to], or null. Scans backwards from `to`. */
export function lastEdge(trace: Trace, edge: TriggerEdge, from: number, to: number): number | null {
  const { times, levels } = trace;
  let i = times.length - 1;
  while (i > 0 && times[i] > to) i--;
  for (; i > 0 && times[i] > from; i--) {
    const before = levels[i - 1];
    const after = levels[i];
    if (edge === 'rising' ? before === 0 && after === 1 : before === 1 && after === 0) return times[i];
  }
  return null;
}

/** Value of a step-wise recorded signal at time t (NaN if nothing recorded yet). */
export function voltAt(trace: Trace, t: number): number {
  let lo = 0;
  let hi = trace.times.length - 1;
  if (hi < 0 || trace.times[0] > t) return Number.NaN;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (trace.times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return trace.volts[lo];
}

export interface VoltStats {
  min: number;
  max: number;
  /** Time-weighted average (what a multimeter / RC filter would show). */
  avg: number;
}

export function voltStats(trace: Trace, t0: number, t1: number): VoltStats | null {
  let v = voltAt(trace, t0);
  let cursor = t0;
  let min = Infinity;
  let max = -Infinity;
  let area = 0;
  let span = 0;
  const account = (until: number) => {
    if (Number.isNaN(v)) return;
    min = Math.min(min, v);
    max = Math.max(max, v);
    area += v * (until - cursor);
    span += until - cursor;
  };
  for (let i = 0; i < trace.times.length; i++) {
    const t = trace.times[i];
    if (t <= t0) continue;
    if (t > t1) break;
    account(t);
    cursor = t;
    v = trace.volts[i];
  }
  account(t1);
  return span > 0 ? { min, max, avg: area / span } : null;
}

export interface WaveStats {
  /** Hz, from consecutive rising edges inside the window; null if fewer than two. */
  frequency: number | null;
  /** Fraction of the window spent high (0..1). */
  duty: number;
  /** Width of the last complete high pulse (ns). */
  highWidth: number | null;
  /** Width of the last complete low pulse (ns). */
  lowWidth: number | null;
}

/** Level at time t (the last change at or before t); -1 when nothing was recorded yet. */
export function levelAt(trace: Trace, t: number): number {
  let lo = 0;
  let hi = trace.times.length - 1;
  if (hi < 0 || trace.times[0] > t) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (trace.times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return trace.levels[lo];
}

export function waveStats(trace: Trace, t0: number, t1: number): WaveStats {
  const { times, levels } = trace;
  let highTime = 0;
  let cursor = t0;
  let level = levelAt(trace, t0);
  const rising: number[] = [];
  let highWidth: number | null = null;
  let lowWidth: number | null = null;
  let lastEdge: number | null = null;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (t <= t0) continue;
    if (t > t1) break;
    if (level === 1) highTime += t - cursor;
    const next = levels[i];
    if (lastEdge !== null) {
      if (level === 1 && next !== 1) highWidth = t - lastEdge;
      if (level === 0 && next !== 0) lowWidth = t - lastEdge;
    }
    if (next === 1 && level !== 1) rising.push(t);
    if (next !== level) lastEdge = t;
    level = next;
    cursor = t;
  }
  if (level === 1) highTime += t1 - cursor;
  const span = t1 - t0;
  const frequency =
    rising.length >= 2 ? ((rising.length - 1) * 1e9) / (rising[rising.length - 1] - rising[0]) : null;
  return { frequency, duty: span > 0 ? highTime / span : 0, highWidth, lowWidth };
}

export function formatNs(ns: number): string {
  const abs = Math.abs(ns);
  if (abs >= 1e9) return `${(ns / 1e9).toFixed(3)} s`;
  if (abs >= 1e6) return `${(ns / 1e6).toFixed(3)} ms`;
  if (abs >= 1e3) return `${(ns / 1e3).toFixed(2)} µs`;
  return `${ns.toFixed(0)} ns`;
}

export function formatHz(hz: number): string {
  if (hz >= 1e6) return `${(hz / 1e6).toFixed(3)} MHz`;
  if (hz >= 1e3) return `${(hz / 1e3).toFixed(3)} kHz`;
  return `${hz.toFixed(2)} Hz`;
}
