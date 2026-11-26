import type { Pin } from './circuit';
import type { ScheduledEvent } from './event-queue';
import type { Simulation } from './simulation';

export interface BusPins {
  sda?: Pin;
  scl?: Pin;
}

export interface SpiTracePins {
  mosi?: Pin;
  miso?: Pin;
  sck?: Pin;
}

type Edge = [offsetNs: number, level: 0 | 1];

/**
 * Synthesises the wire-level waveform of byte-level buses (I2C, SPI) for the oscilloscope / logic analyser.
 * The bus models complete whole bytes without toggling pins, so edges are produced only for probed pins and
 * only as probe overrides (`Pin.setTrace`); the electrical model is never touched.
 */
abstract class BusTracer {
  /** Simulated time until which already-planned edges occupy the wire. */
  protected cursor = 0;
  private readonly levels = new Map<Pin, number>();
  private pendingRelease: ScheduledEvent[] = [];

  constructor(
    protected readonly sim: Simulation,
    private readonly vcc: number,
  ) {}

  protected touch(...pins: (Pin | undefined)[]): void {
    for (const pin of pins) if (pin?.net) pin.net.activity++;
  }

  protected begin(): number {
    for (const event of this.pendingRelease) this.sim.cancel(event);
    this.pendingRelease = [];
    return Math.max(this.sim.now, this.cursor);
  }

  protected play(pin: Pin | undefined, t0: number, edges: Edge[]): void {
    if (!pin?.traced) return;
    for (const [offset, level] of edges) {
      this.sim.scheduleAt(t0 + offset, () => {
        if (this.levels.get(pin) === level) return;
        this.levels.set(pin, level);
        pin.setTrace(level ? this.vcc : 0);
      });
    }
  }

  protected release(pin: Pin | undefined, at: number): void {
    if (!pin?.traced) return;
    const event = this.sim.scheduleAt(at, () => {
      this.levels.delete(pin);
      pin.setTrace(null);
    });
    this.pendingRelease.push(event);
  }
}

/** I2C: START, address/data bytes with ACK bit, STOP at the given bit period. */
export class I2cTracer extends BusTracer {
  private idle = true;

  constructor(
    sim: Simulation,
    private readonly pins: () => BusPins,
    vcc: number,
  ) {
    super(sim, vcc);
  }

  private active(): boolean {
    const { sda, scl } = this.pins();
    this.touch(sda, scl); // every transfer calls this first, probed or not
    return !!(sda?.traced || scl?.traced);
  }

  start(bitNs: number): void {
    if (!this.active()) return;
    const { sda, scl } = this.pins();
    const t0 = this.begin();
    this.cursor = t0 + bitNs;
    this.idle = false;
    this.play(sda, t0, [[0, 1], [0.5 * bitNs, 0]]);
    this.play(scl, t0, [[0.2 * bitNs, 1], [0.8 * bitNs, 0]]);
  }

  /** One byte (MSB first) plus the ACK bit; `ack` true pulls SDA low in the ninth clock. */
  byte(value: number, ack: boolean, bitNs: number): void {
    if (!this.active()) return;
    const { sda, scl } = this.pins();
    const t0 = this.begin();
    this.cursor = t0 + 9 * bitNs;
    const sdaEdges: Edge[] = [];
    const sclEdges: Edge[] = [];
    for (let i = 0; i < 9; i++) {
      const level = i < 8 ? (value >> (7 - i)) & 1 : ack ? 0 : 1;
      sdaEdges.push([i * bitNs, level as 0 | 1]);
      sclEdges.push([(i + 0.3) * bitNs, 1], [(i + 0.8) * bitNs, 0]);
    }
    this.play(sda, t0, sdaEdges);
    this.play(scl, t0, sclEdges);
  }

  stop(bitNs: number): void {
    if (!this.active()) return;
    const { sda, scl } = this.pins();
    const t0 = this.begin();
    this.cursor = t0 + bitNs;
    if (this.idle) return;
    this.idle = true;
    this.play(sda, t0, [[0, 0], [0.5 * bitNs, 1]]);
    this.play(scl, t0, [[0.25 * bitNs, 1]]);
    this.release(sda, t0 + bitNs);
    this.release(scl, t0 + bitNs);
  }
}

/** SPI mode 0, MSB first: eight SCK pulses per byte with MOSI/MISO data. */
export class SpiTracer extends BusTracer {
  constructor(
    sim: Simulation,
    private readonly pins: () => SpiTracePins,
    vcc: number,
  ) {
    super(sim, vcc);
  }

  byte(mosi: number, miso: number, byteNs: number): void {
    const { mosi: mosiPin, miso: misoPin, sck } = this.pins();
    this.touch(mosiPin, misoPin, sck);
    if (!(mosiPin?.traced || misoPin?.traced || sck?.traced)) return;
    const t0 = this.begin();
    this.cursor = t0 + byteNs;
    const bitNs = byteNs / 8;
    const mosiEdges: Edge[] = [];
    const misoEdges: Edge[] = [];
    const sckEdges: Edge[] = [];
    for (let i = 0; i < 8; i++) {
      mosiEdges.push([i * bitNs, ((mosi >> (7 - i)) & 1) as 0 | 1]);
      misoEdges.push([i * bitNs, ((miso >> (7 - i)) & 1) as 0 | 1]);
      sckEdges.push([(i + 0.5) * bitNs, 1], [(i + 1) * bitNs - 1, 0]);
    }
    this.play(mosiPin, t0, mosiEdges);
    this.play(misoPin, t0, misoEdges);
    this.play(sck, t0, sckEdges);
    for (const pin of [mosiPin, misoPin, sck]) this.release(pin, t0 + byteNs);
  }
}
