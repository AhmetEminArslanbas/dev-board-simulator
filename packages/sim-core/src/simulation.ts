import { Circuit, Pin } from './circuit';
import { EventCallback, EventQueue, ScheduledEvent } from './event-queue';
import { Part } from './part';
import { RadioMedium } from './radio';
import { us } from './time';

/** Time of the next pending event; `version` changes whenever an event is scheduled. */
export interface RunLimit {
  readonly version: number;
  nextTime(): number;
}

/** A device with its own instruction clock (an MCU core). */
export interface ClockedDevice {
  readonly id: string;
  /** Local time of the device in ns. */
  readonly timeNs: number;
  /**
   * Execute until local time reaches `targetNs` or `limit.nextTime()` (re-read whenever `limit.version`
   * changes), whichever is smaller. Must stop as soon as possible after the limit.
   */
  runUntil(targetNs: number, limit: RunLimit): void;
  /**
   * Optional: global time may not pass this point yet (a device driven by an external process that has only
   * reported up to here). `runUntil`/`runFor` of the simulation then return early.
   */
  readonly horizonNs?: number;
}

export interface SimulationOptions {
  /** Maximum time devices run between synchronisation points (bounds skew between MCUs). */
  sliceNs?: number;
}

/**
 * Owns the virtual clock, the circuit and all parts.
 *
 * Every device runs up to the next pending event, so part behaviour (sensor replies, radio packets...) is
 * timed exactly relative to the MCU that triggered it. Between several MCUs the skew is bounded by `sliceNs`.
 */
export class Simulation {
  readonly circuit = new Circuit();
  readonly parts = new Map<string, Part>();
  readonly radio = new RadioMedium(this);
  private readonly devices: ClockedDevice[] = [];
  private readonly queue = new EventQueue();
  private currentTime = 0;
  private runningDevice: ClockedDevice | null = null;
  private eventTime: number | null = null;
  readonly sliceNs: number;

  constructor(options: SimulationOptions = {}) {
    this.sliceNs = options.sliceNs ?? us(100);
    this.circuit.clock = () => this.now;
  }

  /** Current virtual time (ns). Inside a device's run this is that device's local time. */
  get now(): number {
    if (this.eventTime !== null) return this.eventTime;
    if (this.runningDevice) return this.runningDevice.timeNs;
    return this.currentTime;
  }

  addPart<T extends Part>(part: T): T {
    if (this.parts.has(part.id)) throw new Error(`Duplicate part id ${part.id}`);
    this.parts.set(part.id, part);
    for (const pin of part.pins.values()) this.circuit.addPin(pin);
    for (const element of part.elements) this.circuit.addElement(element);
    for (const [a, b] of part.links) this.circuit.connect(a, b);
    if (isClockedDevice(part)) this.devices.push(part);
    part.attach(this);
    return part;
  }

  getPart<T extends Part = Part>(id: string): T {
    const part = this.parts.get(id);
    if (!part) throw new Error(`Unknown part ${id}`);
    return part as T;
  }

  /** Resolves "partId.pinName". */
  resolvePin(ref: string): Pin {
    const dot = ref.indexOf('.');
    if (dot < 0) throw new Error(`Pin reference must be "part.pin": ${ref}`);
    return this.getPart(ref.slice(0, dot)).pin(ref.slice(dot + 1));
  }

  connect(a: Pin | string, b: Pin | string): void {
    const pa = typeof a === 'string' ? this.resolvePin(a) : a;
    const pb = typeof b === 'string' ? this.resolvePin(b) : b;
    this.circuit.connect(pa, pb);
  }

  scheduleAt(timeNs: number, callback: EventCallback): ScheduledEvent {
    return this.queue.push(Math.max(timeNs, this.now), callback);
  }

  schedule(delayNs: number, callback: EventCallback): ScheduledEvent {
    return this.scheduleAt(this.now + delayNs, callback);
  }

  cancel(event: ScheduledEvent | null | undefined): void {
    if (event) event.cancelled = true;
  }

  /** Advances the whole simulation by `durationNs`. */
  runFor(durationNs: number): void {
    this.runUntil(this.currentTime + durationNs);
  }

  runUntil(endNs: number): void {
    this.circuit.build();
    const queue = this.queue;
    const limit: RunLimit = {
      get version() {
        return queue.version;
      },
      nextTime: () => queue.nextTime,
    };
    while (this.currentTime < endNs) {
      const horizon = this.horizon();
      if (horizon <= this.currentTime) break;
      const target = Math.min(this.currentTime + this.sliceNs, endNs, this.queue.nextTime, horizon);
      for (const device of this.devices) {
        this.runningDevice = device;
        try {
          device.runUntil(target, limit);
        } finally {
          this.runningDevice = null;
        }
      }
      // A device may have scheduled an event earlier than `target`; global time stops there.
      this.currentTime = Math.max(this.currentTime, Math.min(target, this.queue.nextTime));
      this.fireDueEvents();
    }
  }

  /** Earliest `horizonNs` of all devices (Infinity when none limits the simulation). */
  horizon(): number {
    let horizon = Number.POSITIVE_INFINITY;
    for (const device of this.devices) {
      const h = device.horizonNs;
      if (h !== undefined && h < horizon) horizon = h;
    }
    return horizon;
  }

  private fireDueEvents(): void {
    for (;;) {
      const event = this.queue.popUntil(this.currentTime);
      if (!event) return;
      this.eventTime = event.time;
      try {
        event.callback();
      } finally {
        this.eventTime = null;
      }
    }
  }
}

function isClockedDevice(part: Part): part is Part & ClockedDevice {
  return typeof (part as Partial<ClockedDevice>).runUntil === 'function';
}
