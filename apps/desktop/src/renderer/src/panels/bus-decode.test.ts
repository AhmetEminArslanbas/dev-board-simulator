import { describe, expect, it } from 'vitest';
import { decodeI2c, decodeUart } from './bus-decode';
import type { Trace } from './waveform';

function trace(points: [number, number][]): Trace {
  return { times: points.map((p) => p[0]), levels: points.map((p) => p[1]), volts: points.map((p) => p[1] * 5) };
}

describe('bus decoder', () => {
  it('decodes an I2C write of address 0x27 and one data byte', () => {
    const sda: [number, number][] = [[0, 1]];
    const scl: [number, number][] = [[0, 1]];
    let t = 100;
    sda.push([t, 0]); // START
    t += 100;
    scl.push([t, 0]);
    const sendByte = (byte: number, ack: boolean) => {
      for (let i = 0; i < 9; i++) {
        t += 100;
        sda.push([t, i < 8 ? (byte >> (7 - i)) & 1 : ack ? 0 : 1]);
        t += 100;
        scl.push([t, 1]);
        t += 100;
        scl.push([t, 0]);
      }
    };
    sendByte(0x4e, true);
    sendByte(0xa5, true);
    t += 100;
    sda.push([t, 0]);
    t += 100;
    scl.push([t, 1]);
    t += 100;
    sda.push([t, 1]); // STOP
    const notes = decodeI2c(trace(sda), trace(scl)).map((n) => n.text);
    expect(notes).toEqual(['S', '0x27 W A', '0xA5 A', 'P']);
  });

  it('decodes a UART byte at 9600 baud', () => {
    const bit = 1e9 / 9600;
    const byte = 0x41;
    const pts: [number, number][] = [[0, 1], [1000, 0]];
    for (let i = 0; i < 8; i++) pts.push([1000 + (i + 1) * bit, (byte >> i) & 1]);
    pts.push([1000 + 9 * bit, 1]);
    const notes = decodeUart(trace(pts), 9600);
    expect(notes.map((n) => n.text)).toEqual(["0x41 'A'"]);
  });
});
