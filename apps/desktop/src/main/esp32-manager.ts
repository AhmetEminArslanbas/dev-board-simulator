import { WebContents, app, ipcMain } from 'electron';
import { NodeEsp32Host, findQemuDir } from '@sim/mcu-esp32/node';
import { Esp32Command, Esp32Event, IPC } from '../shared/api';

/**
 * Owns the QEMU processes of the ESP32 boards; the simulation worker sends commands and receives serial bytes
 * and GPIO bridge frames. QEMU never waits for this round trip in normal operation: it only pauses itself when it
 * runs more than the board's sync window ahead of the simulation.
 */
class Esp32Manager {
  private readonly hosts = new Map<string, NodeEsp32Host>();
  private readonly watched = new Set<number>();

  handle(sender: WebContents, boardId: string, command: Esp32Command): void {
    const key = `${sender.id}:${boardId}`;
    if (command.op === 'start') {
      this.hosts.get(key)?.stop();
      const host = new NodeEsp32Host({ qemuDir: findQemuDir(app.isPackaged ? process.resourcesPath : undefined) ?? undefined });
      const { session } = command;
      const emit = (event: Esp32Event) => {
        if (!sender.isDestroyed()) sender.send(IPC.esp32Event, event);
      };
      // Socket chunks that arrive in the same event-loop turn travel as one IPC message.
      let bridgeChunks: Uint8Array[] = [];
      host.onBridge((bytes) => {
        if (!bridgeChunks.length) {
          setImmediate(() => {
            const chunks = bridgeChunks;
            bridgeChunks = [];
            emit({ boardId, session, kind: 'bridge', bytes: concat(chunks) });
          });
        }
        bridgeChunks.push(bytes);
      });
      host.onSerial((bytes) => emit({ boardId, session, kind: 'serial', bytes }));
      host.onBridgeStatus((bridge) => emit({ boardId, session, kind: 'status', bridge }));
      host.onError((message) => emit({ boardId, session, kind: 'error', message }));
      host.onNetwork((info) => emit({ boardId, session, kind: 'network', webPort: info.webPort }));
      this.hosts.set(key, host);
      this.watch(sender);
      host.start(command.firmware, command.machine, command.options);
      return;
    }
    const host = this.hosts.get(key);
    if (!host) return;
    if (command.op === 'write') host.write(command.bytes);
    else if (command.op === 'bridge') host.sendBridge(command.bytes);
    else if (command.op === 'pause') host.pause();
    else if (command.op === 'resume') host.resume();
    else {
      host.stop();
      this.hosts.delete(key);
    }
  }

  stopAll(senderId?: number): void {
    for (const [key, host] of this.hosts) {
      if (senderId !== undefined && !key.startsWith(`${senderId}:`)) continue;
      host.stop();
      this.hosts.delete(key);
    }
  }

  /** A reloaded or closed window loses its worker, so its QEMU processes must not outlive it. */
  private watch(sender: WebContents): void {
    if (this.watched.has(sender.id)) return;
    this.watched.add(sender.id);
    const id = sender.id;
    sender.on('did-start-loading', () => this.stopAll(id));
    sender.once('destroyed', () => {
      this.stopAll(id);
      this.watched.delete(id);
    });
  }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

export function registerEsp32Ipc(): void {
  const manager = new Esp32Manager();
  ipcMain.on(IPC.esp32Command, (e, boardId: string, command: Esp32Command) => manager.handle(e.sender, boardId, command));
  app.on('before-quit', () => manager.stopAll());
  app.on('will-quit', () => manager.stopAll());
}
