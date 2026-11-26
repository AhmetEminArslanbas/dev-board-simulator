export const NS_PER_US = 1_000;
export const NS_PER_MS = 1_000_000;
export const NS_PER_S = 1_000_000_000;

export const us = (value: number): number => value * NS_PER_US;
export const ms = (value: number): number => value * NS_PER_MS;
export const seconds = (value: number): number => value * NS_PER_S;

/** Parses durations such as "1500", "250ms", "20us", "2s" into nanoseconds (bare numbers are ms). */
export function parseDuration(text: string): number {
  const match = /^\s*([\d.]+)\s*(ns|us|µs|ms|s)?\s*$/.exec(text);
  if (!match) throw new Error(`Invalid duration: ${text}`);
  const value = Number(match[1]);
  switch (match[2]) {
    case 'ns':
      return value;
    case 'us':
    case 'µs':
      return us(value);
    case 's':
      return seconds(value);
    default:
      return ms(value);
  }
}

export function formatTime(ns: number): string {
  if (ns >= NS_PER_S) return `${(ns / NS_PER_S).toFixed(3)}s`;
  if (ns >= NS_PER_MS) return `${(ns / NS_PER_MS).toFixed(3)}ms`;
  return `${(ns / NS_PER_US).toFixed(1)}us`;
}
