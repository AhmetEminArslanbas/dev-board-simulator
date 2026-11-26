import { Simulation } from '@sim/core';
import { BridgeFrame, RMT_CHANNELS, RMT_LAST, RMT_OP_DATA, RMT_OP_MASK, RMT_OP_SEND, SIG_RMT_OUT0 } from './bridge-protocol';

const DURATION_MASK = 0x7fff;
const LEVEL_BIT = 0x8000;

interface Channel {
  words: number[];
  /** A transmission is running: the next chunk starts where the previous one ended. */
  active: boolean;
  /** Simulation time the last chunk ends. */
  endsAt: number;
  idle: boolean;
}

/**
 * RMT transmit channels of the classic ESP32: QEMU sends the RAM words of each chunk when its transmitter reaches it,
 * and the (duration, level) pairs are replayed as edges on the pads routed to the channel's output signal. Carrier
 * modulation is not played (the pad shows the envelope).
 */
export class Esp32Rmt {
  private readonly channels: Channel[] = [];
  private generation = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly drive: (signal: number, high: boolean) => void,
  ) {
    this.reset();
  }

  idleLevel(channel: number): boolean {
    return this.channels[channel]?.idle ?? false;
  }

  /**
   * End of the waveform scheduled for running transmissions: the simulation may not pass it before the next chunk
   * arrives, or that chunk could no longer follow without a gap (QEMU reads it only when its transmitter gets there).
   */
  get holdUntil(): number {
    let until = Number.POSITIVE_INFINITY;
    for (const ch of this.channels) if (ch.active) until = Math.min(until, ch.endsAt);
    return until;
  }

  /** Handles an RMT frame on receipt; `at` is the simulation time of its QEMU timestamp. */
  onFrame(frame: BridgeFrame, at: number): void {
    const ch = this.channels[frame.pin];
    if (!ch) return;
    const op = frame.flags & RMT_OP_MASK;
    if (op === RMT_OP_DATA) ch.words.push(frame.arg >>> 0);
    else if (op === RMT_OP_SEND) this.play(frame.pin, ch, frame, at);
  }

  reset(): void {
    this.generation++;
    this.channels.length = 0;
    for (let i = 0; i < RMT_CHANNELS; i++) this.channels.push({ words: [], active: false, endsAt: 0, idle: false });
  }

  private play(index: number, ch: Channel, frame: BridgeFrame, at: number): void {
    const signal = SIG_RMT_OUT0 + index;
    const tickNs = frame.arg / 1000;
    const generation = this.generation;
    const schedule = (time: number, high: boolean, idle?: boolean) =>
      this.sim.scheduleAt(time, () => {
        if (generation !== this.generation) return;
        if (idle !== undefined) ch.idle = idle;
        this.drive(signal, high);
      });
    let t = Math.max(ch.active ? ch.endsAt : at, this.sim.now);
    const words = ch.words;
    ch.words = [];
    outer: for (const word of words) {
      for (const half of [word & 0xffff, word >>> 16]) {
        const duration = half & DURATION_MASK;
        if (!duration) break outer;
        schedule(t, (half & LEVEL_BIT) !== 0);
        t += duration * tickNs;
      }
    }
    ch.endsAt = t;
    ch.active = (frame.flags & RMT_LAST) === 0;
    if (!ch.active) {
      const idle = (frame.extra & 1) !== 0;
      schedule(t, idle, idle);
    }
  }
}
