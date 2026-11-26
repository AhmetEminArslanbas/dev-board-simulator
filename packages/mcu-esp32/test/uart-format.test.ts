import { describe, expect, it } from 'vitest';
import { NS_PER_MS, NS_PER_S, Part, Pin, Simulation } from '@sim/core';
import { ESP32_VCC } from '../src/boards';
import { SIG_UART, UART_PARITY, UART_PARITY_ODD, UART_RX_INV, UART_STOP2, UART_TX_INV } from '../src/bridge-protocol';
import { Esp32Uarts } from '../src/uart';

class Pad extends Part {
  readonly io = this.addPin('IO');
  constructor() {
    super('pad', 'pad');
  }
}

const BAUD = 100_000;

/** UART2 whose TX signal drives a pad that its own RX also listens to (loopback). */
function setup() {
  const sim = new Simulation();
  const pad = new Pad();
  sim.addPart(pad);
  const levels: { t: number; high: boolean }[] = [];
  const received: number[] = [];
  const uarts = new Esp32Uarts(sim, {
    drive: (signal, high) => {
      expect(signal).toBe(SIG_UART[2]);
      levels.push({ t: sim.now, high });
      pad.io.drive(high ? ESP32_VCC : 0, 50);
    },
    receive: (_uart, byte) => received.push(byte),
  });
  return { sim, pin: pad.io as Pin, uarts, levels, received };
}

/** Line level in each bit cell of a frame that started at `start`. */
function bitsAt(levels: { t: number; high: boolean }[], start: number, count: number): number[] {
  const bitNs = NS_PER_S / BAUD;
  return Array.from({ length: count }, (_, i) => {
    const at = start + (i + 0.5) * bitNs;
    const last = levels.filter((l) => l.t <= at).at(-1);
    return last?.high ? 1 : 0;
  });
}

describe('ESP32 UART frame format on the bridge', () => {
  it('adds an even parity bit and inverts the TX line (SBUS style)', () => {
    const { sim, uarts, levels } = setup();
    uarts.setFormat(2, UART_PARITY | UART_STOP2 | UART_TX_INV);
    expect(levels.at(-1)).toEqual({ t: 0, high: false }); // idle goes low once TX is inverted
    sim.schedule(NS_PER_MS, () => uarts.transmit(2, 0x03, BAUD));
    sim.runFor(2 * NS_PER_MS);
    // logical: start 0, data 1 1 0 0 0 0 0 0, parity 0 (two ones), stop 1 → inverted on the pad
    expect(bitsAt(levels, NS_PER_MS, 11)).toEqual([1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0]);
  });

  it('uses odd parity when asked', () => {
    const { sim, uarts, levels } = setup();
    uarts.setFormat(2, UART_PARITY | UART_PARITY_ODD);
    sim.schedule(NS_PER_MS, () => uarts.transmit(2, 0x03, BAUD));
    sim.runFor(2 * NS_PER_MS);
    expect(bitsAt(levels, NS_PER_MS, 11)).toEqual([0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 1]);
  });

  it('decodes an inverted 8E2 stream on the RX pad', () => {
    const { sim, pin, uarts, received } = setup();
    const format = UART_PARITY | UART_STOP2 | UART_TX_INV | UART_RX_INV;
    uarts.setFormat(2, format);
    uarts.setBaud(2, BAUD);
    uarts.route(2, 16, pin);
    const bytes = [0x0f, 0xe0, 0x03, 0x00];
    bytes.forEach((b, i) => sim.schedule(NS_PER_MS + i * 12 * (NS_PER_S / BAUD), () => uarts.transmit(2, b, BAUD)));
    sim.runFor(3 * NS_PER_MS);
    expect(received).toEqual(bytes);
  });
});
