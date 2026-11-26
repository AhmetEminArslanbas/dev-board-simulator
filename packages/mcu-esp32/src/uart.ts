import { NS_PER_S, Pin, Simulation, UartRx } from '@sim/core';
import { ESP32_VCC } from './boards';
import { SIG_UART, UART_PARITY, UART_PARITY_ODD, UART_RX_INV, UART_TX_INV } from './bridge-protocol';

const DEFAULT_BAUD = 115_200;

export interface Esp32UartHooks {
  /** Drives every pad routed to output `signal` at the current simulation time. */
  drive(signal: number, high: boolean): void;
  /** Hands a byte decoded on the RX pad of UART `uart` to QEMU. */
  receive(uart: number, byte: number): void;
}

/**
 * UART1/UART2 of the classic ESP32 on the pins: QEMU paces the TX bytes at the baud rate and each one is played as a
 * waveform in the UART's frame format (parity, stop bits, inversion) on the pads routed to the UART's TX signal; the pad routed to its RX signal is decoded with `UartRx`.
 * Receivers live as long as the board (a `UartRx` cannot be detached from its pin), unused ones are disabled.
 */
export class Esp32Uarts {
  private readonly bauds = new Map<number, number>();
  /** UART_PARITY… flags per UART; absent: 8N1. */
  private readonly formats = new Map<number, number>();
  private readonly receivers = new Map<string, { uart: number; rx: UartRx }>();
  private generation = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: Esp32UartHooks,
  ) {}

  setBaud(uart: number, baud: number): void {
    this.bauds.set(uart, baud);
    for (const r of this.receivers.values()) if (r.uart === uart) r.rx.baud = baud;
  }

  /** Applies the frame format flags QEMU sends with every UART frame. */
  setFormat(uart: number, flags: number): void {
    const wasInverted = this.txInverted(uart);
    this.formats.set(uart, flags);
    for (const r of this.receivers.values()) if (r.uart === uart) this.configure(r.rx, uart);
    const signal = SIG_UART[uart];
    if (signal !== undefined && wasInverted !== this.txInverted(uart)) this.hooks.drive(signal, !this.txInverted(uart));
  }

  txInverted(uart: number): boolean {
    return ((this.formats.get(uart) ?? 0) & UART_TX_INV) !== 0;
  }

  /** Plays one byte on the TX pads of `uart` in its frame format, its start bit beginning now. */
  transmit(uart: number, byte: number, baud: number): void {
    const signal = SIG_UART[uart];
    if (signal === undefined || baud <= 0) return;
    this.setBaud(uart, baud);
    const flags = this.formats.get(uart) ?? 0;
    const bitNs = NS_PER_S / baud;
    const start = this.sim.now;
    const generation = this.generation;
    const bits = [0, ...Array.from({ length: 8 }, (_, i) => (byte >> i) & 1)];
    if (flags & UART_PARITY) {
      const ones = bits.reduce((n, b) => n + b, 0);
      bits.push((ones + (flags & UART_PARITY_ODD ? 1 : 0)) % 2);
    }
    bits.push(1);
    const inverted = (flags & UART_TX_INV) !== 0;
    bits.forEach((bit, i) => {
      if (i > 0 && bit === bits[i - 1]) return;
      this.sim.scheduleAt(start + i * bitNs, () => {
        if (generation === this.generation) this.hooks.drive(signal, (bit === 1) !== inverted);
      });
    });
  }

  private configure(rx: UartRx, uart: number): void {
    const flags = this.formats.get(uart) ?? 0;
    rx.parity = flags & UART_PARITY ? (flags & UART_PARITY_ODD ? 'odd' : 'even') : 'none';
    rx.inverted = (flags & UART_RX_INV) !== 0;
  }

  /** The firmware fed the RX signal of `uart` from `gpio` (undefined: from no pad). */
  route(uart: number, gpio: number | undefined, pin: Pin | undefined): void {
    for (const r of this.receivers.values()) if (r.uart === uart) r.rx.enabled = false;
    if (gpio === undefined || !pin) return;
    const key = `${uart}:${gpio}`;
    let entry = this.receivers.get(key);
    if (!entry) {
      const rx = new UartRx(this.sim, pin, this.bauds.get(uart) ?? DEFAULT_BAUD, (byte) => this.hooks.receive(uart, byte), ESP32_VCC);
      entry = { uart, rx };
      this.receivers.set(key, entry);
    }
    entry.rx.baud = this.bauds.get(uart) ?? entry.rx.baud;
    this.configure(entry.rx, uart);
    entry.rx.enabled = true;
    entry.rx.reportBaudMismatch = true;
  }

  reset(): void {
    this.generation++;
    this.bauds.clear();
    this.formats.clear();
    for (const r of this.receivers.values()) r.rx.enabled = false;
  }
}
