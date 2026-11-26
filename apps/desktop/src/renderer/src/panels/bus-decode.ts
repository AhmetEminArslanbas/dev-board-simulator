import { Trace, levelAt } from './waveform';

export interface Annotation {
  t0: number;
  t1: number;
  text: string;
  /** Marks a NACK / framing error. */
  error?: boolean;
}

const high = (level: number) => level !== 0; // floating (2) is a pulled-up idle line

const hex = (byte: number) => `0x${byte.toString(16).toUpperCase().padStart(2, '0')}`;

/** I2C: START/STOP are SDA edges while SCL is high; data bits are sampled on SCL rising edges (8 bits + ACK). */
export function decodeI2c(sda: Trace, scl: Trace): Annotation[] {
  const events = [
    ...sda.times.map((t, i) => ({ t, line: 'sda' as const, level: sda.levels[i] })),
    ...scl.times.map((t, i) => ({ t, line: 'scl' as const, level: scl.levels[i] })),
  ].sort((a, b) => a.t - b.t);
  const out: Annotation[] = [];
  let sdaHigh = true;
  let sclHigh = true;
  let bits: number[] = [];
  let byteStart = 0;
  let first = true;
  for (const e of events) {
    const level = high(e.level);
    if (e.line === 'sda') {
      if (sclHigh && level !== sdaHigh) {
        out.push({ t0: e.t, t1: e.t, text: level ? 'P' : 'S' });
        bits = [];
        first = !level;
      }
      sdaHigh = level;
    } else {
      if (level && !sclHigh) {
        if (!bits.length) byteStart = e.t;
        bits.push(sdaHigh ? 1 : 0);
        if (bits.length === 9) {
          const byte = bits.slice(0, 8).reduce((acc, b) => (acc << 1) | b, 0);
          const ack = bits[8] === 0;
          const text = first ? `${hex(byte >> 1)} ${byte & 1 ? 'R' : 'W'}` : hex(byte);
          out.push({ t0: byteStart, t1: e.t, text: `${text} ${ack ? 'A' : 'N'}`, error: !ack });
          bits = [];
          first = false;
        }
      }
      sclHigh = level;
    }
  }
  return out;
}

/** UART 8N1: a falling edge from idle starts a frame; bits are sampled mid-bit. */
export function decodeUart(trace: Trace, baud: number): Annotation[] {
  const bitNs = 1e9 / baud;
  const out: Annotation[] = [];
  let lastEnd = -Infinity;
  for (let i = 1; i < trace.times.length; i++) {
    const t = trace.times[i];
    if (t < lastEnd || high(trace.levels[i - 1]) === false || trace.levels[i] !== 0) continue;
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      if (levelAt(trace, t + (1.5 + b) * bitNs) === 1) byte |= 1 << b;
    }
    const stopOk = levelAt(trace, t + 9.5 * bitNs) !== 0;
    const printable = byte >= 0x20 && byte < 0x7f;
    out.push({
      t0: t,
      t1: t + 10 * bitNs,
      text: printable ? `${hex(byte)} '${String.fromCharCode(byte)}'` : hex(byte),
      error: !stopOk,
    });
    lastEnd = t + 9.5 * bitNs;
  }
  return out;
}
