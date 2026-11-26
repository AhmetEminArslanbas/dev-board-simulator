import type { StateFrame } from './protocol';

/** Fan-out of worker state frames to components that update the DOM directly (no React re-render). */
export class StateBus {
  private readonly listeners = new Set<(frame: StateFrame) => void>();

  subscribe(listener: (frame: StateFrame) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(frame: StateFrame): void {
    for (const listener of this.listeners) listener(frame);
  }
}
