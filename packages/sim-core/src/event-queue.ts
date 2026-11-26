export type EventCallback = () => void;

export interface ScheduledEvent {
  readonly time: number;
  readonly seq: number;
  readonly callback: EventCallback;
  cancelled: boolean;
}

/** Binary min-heap ordered by (time, insertion order) so simultaneous events stay FIFO. */
export class EventQueue {
  private heap: ScheduledEvent[] = [];
  private seqCounter = 0;
  /** Incremented on every push; lets hot loops skip re-reading `nextTime`. */
  version = 0;

  get size(): number {
    return this.heap.length;
  }

  /** Time of the earliest pending event, or +Infinity when empty. */
  get nextTime(): number {
    this.dropCancelledHead();
    return this.heap.length ? this.heap[0].time : Number.POSITIVE_INFINITY;
  }

  push(time: number, callback: EventCallback): ScheduledEvent {
    const event: ScheduledEvent = { time, seq: this.seqCounter++, callback, cancelled: false };
    this.heap.push(event);
    this.siftUp(this.heap.length - 1);
    this.version++;
    return event;
  }

  /** Removes and returns the earliest event if its time is <= limit. */
  popUntil(limit: number): ScheduledEvent | undefined {
    this.dropCancelledHead();
    if (!this.heap.length || this.heap[0].time > limit) return undefined;
    return this.popHead();
  }

  clear(): void {
    this.heap = [];
  }

  private dropCancelledHead(): void {
    while (this.heap.length && this.heap[0].cancelled) this.popHead();
  }

  private popHead(): ScheduledEvent {
    const top = this.heap[0];
    const last = this.heap.pop()!;
    if (this.heap.length) {
      this.heap[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private less(a: ScheduledEvent, b: ScheduledEvent): boolean {
    return a.time < b.time || (a.time === b.time && a.seq < b.seq);
  }

  private siftUp(i: number): void {
    const { heap } = this;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(heap[i], heap[parent])) break;
      [heap[i], heap[parent]] = [heap[parent], heap[i]];
      i = parent;
    }
  }

  private siftDown(i: number): void {
    const { heap } = this;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let min = i;
      if (l < heap.length && this.less(heap[l], heap[min])) min = l;
      if (r < heap.length && this.less(heap[r], heap[min])) min = r;
      if (min === i) return;
      [heap[i], heap[min]] = [heap[min], heap[i]];
      i = min;
    }
  }
}
