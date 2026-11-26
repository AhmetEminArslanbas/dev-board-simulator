import type { Esp32Host, Esp32Machine, Esp32NetworkInfo, Esp32StartOptions } from '@sim/mcu-esp32';
import type { Esp32Command, Esp32Event } from '../../../shared/api';
import type { FromWorker } from './protocol';

const hosts = new Map<string, WorkerEsp32Host>();
let nextSession = 1;

/** Board-side end of the IPC chain: commands go worker -> renderer -> Electron main (which owns QEMU), events come back. */
class WorkerEsp32Host implements Esp32Host {
  private session = 0;
  private serialListener: ((bytes: Uint8Array) => void) | null = null;
  private bridgeListener: ((bytes: Uint8Array) => void) | null = null;
  private statusListener: ((available: boolean) => void) | null = null;
  private errorListener: ((message: string) => void) | null = null;
  private networkListener: ((info: Esp32NetworkInfo) => void) | null = null;

  constructor(
    private readonly boardId: string,
    private readonly post: (msg: FromWorker) => void,
  ) {}

  start(firmware: Uint8Array, machine: Esp32Machine, options: Esp32StartOptions): void {
    hosts.set(this.boardId, this);
    this.session = nextSession++;
    this.command({ op: 'start', session: this.session, firmware, machine, options });
  }

  write(bytes: Uint8Array): void {
    this.command({ op: 'write', bytes });
  }

  sendBridge(bytes: Uint8Array): void {
    this.command({ op: 'bridge', bytes });
  }

  pause(): void {
    this.command({ op: 'pause' });
  }

  resume(): void {
    this.command({ op: 'resume' });
  }

  stop(): void {
    if (hosts.get(this.boardId) === this) hosts.delete(this.boardId);
    this.session = 0;
    this.command({ op: 'stop' });
  }

  onSerial(listener: (bytes: Uint8Array) => void): void {
    this.serialListener = listener;
  }

  onBridge(listener: (bytes: Uint8Array) => void): void {
    this.bridgeListener = listener;
  }

  onBridgeStatus(listener: (available: boolean) => void): void {
    this.statusListener = listener;
  }

  onError(listener: (message: string) => void): void {
    this.errorListener = listener;
  }

  onNetwork(listener: (info: Esp32NetworkInfo) => void): void {
    this.networkListener = listener;
  }

  /** @internal called with events forwarded from the main process */
  deliver(event: Esp32Event): void {
    if (event.session !== this.session) return;
    if (event.kind === 'status') this.statusListener?.(event.bridge);
    else if (event.kind === 'error') this.errorListener?.(event.message);
    else if (event.kind === 'network') this.networkListener?.({ webPort: event.webPort });
    else if (event.kind === 'bridge') this.bridgeListener?.(event.bytes);
    else this.serialListener?.(event.bytes);
  }

  private command(command: Esp32Command): void {
    this.post({ type: 'esp32', boardId: this.boardId, command });
  }
}

export const createWorkerEsp32Host = (boardId: string, post: (msg: FromWorker) => void): Esp32Host => new WorkerEsp32Host(boardId, post);

export function deliverEsp32Event(event: Esp32Event): void {
  hosts.get(event.boardId)?.deliver(event);
}
