export const MONITOR_BAUDS = [300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 74880, 115200, 230400, 250000, 500000, 1000000, 2000000];

/** Mismatched baud rates read as noise on real hardware; this reproduces that, deterministically per byte. */
export function garbleText(text: string, seedStart: number): string {
  let seed = seedStart >>> 0;
  let out = '';
  for (const ch of text) {
    if (ch === '\n' || ch === '\r') {
      out += ch;
      continue;
    }
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const pick = seed >>> 24;
    out += pick < 150 ? '�' : String.fromCharCode(0x21 + (pick % 94));
  }
  return out;
}

export interface StampState {
  atLineStart: boolean;
}

/** Prefixes every new line with `[s.mmm]` simulated time; state tracks whether the previous chunk ended with a newline. */
export function stampLines(text: string, timeNs: number, state: StampState): string {
  const secs = (timeNs / 1e9).toFixed(3);
  let out = '';
  for (const ch of text) {
    if (state.atLineStart && ch !== '\n' && ch !== '\r') {
      out += `[${secs}] `;
      state.atLineStart = false;
    }
    out += ch;
    if (ch === '\n') state.atLineStart = true;
  }
  return out;
}
