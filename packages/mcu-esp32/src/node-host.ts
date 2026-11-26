import { ChildProcess, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '@sim/core';
import type { Esp32Host, Esp32Machine, Esp32NetworkInfo, Esp32StartOptions } from './host';

const QEMU_BINARIES: Record<Esp32Machine, string> = {
  esp32: 'qemu-system-xtensa',
  esp32c3: 'qemu-system-riscv32',
};

const GPIO_DEVICES: Record<Esp32Machine, string> = {
  esp32: 'esp32.gpio',
  esp32c3: 'esp32c3.gpio',
};

/** Written by `tools/build-qemu.ps1` next to a QEMU built with the sim-bridge patch. */
const BRIDGE_MARKER = 'sim-bridge.txt';

/**
 * `-icount`: virtual time is derived from the instruction count, so pulse widths are instruction-exact.
 * `auto` keeps the simulation near real time: icount-mode Xtensa emulation manages only ~20 MIPS here, so a fixed
 * shift runs at 37% (shift 3, 125 MIPS) to 57% (shift 5) of real time. The price: under host load `auto` slows
 * the emulated CPU, so code overhead grows in virtual time (a 100 µs pulse measured 115–250 µs). Timers stay exact.
 */
export const DEFAULT_ICOUNT_SHIFT: number | 'auto' = 'auto';

/**
 * Locates QEMU, preferring our own build with the GPIO bridge (`qemu-esp32-custom`) over the stock binaries:
 * repo `tools/` in development, `resources/` in a packaged app.
 */
export function findQemuDir(resourcesPath?: string): string | null {
  let moduleDir: string | undefined;
  try {
    moduleDir = path.dirname(fileURLToPath(import.meta.url));
  } catch {
    moduleDir = undefined; // CommonJS bundle (Electron main): rely on the other candidates
  }
  const roots = [
    resourcesPath,
    moduleDir && path.resolve(moduleDir, '../../../tools'),
    path.resolve(process.cwd(), 'tools'),
    path.resolve(process.cwd(), '../../tools'),
  ].filter((p): p is string => !!p);
  const candidates = ['qemu-esp32-custom', 'qemu-esp32'].flatMap((name) => roots.map((root) => path.join(root, name)));
  return candidates.find((dir) => existsSync(qemuExecutable(dir, 'esp32'))) ?? null;
}

export function qemuExecutable(dir: string, machine: Esp32Machine): string {
  return path.join(dir, 'bin', `${QEMU_BINARIES[machine]}${process.platform === 'win32' ? '.exe' : ''}`);
}

export function qemuHasBridge(dir: string): boolean {
  return existsSync(path.join(dir, BRIDGE_MARKER));
}

/** Every live QEMU process; the exit hook guarantees none outlives this Node process. */
const liveProcesses = new Set<ChildProcess>();
process.once('exit', () => {
  for (const child of liveProcesses) child.kill();
});

const listen = (server: net.Server): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
  });

/** A free local TCP port (released again, so QEMU can bind it a moment later). */
async function freePort(): Promise<number> {
  const server = net.createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * QEMU user-mode network: looks like a home router (192.168.1.1, DHCP from .100, DNS .3); `restrict` cuts the
 * internet but keeps the forwarded web server port.
 */
function networkArgs(internet: boolean, webPort: number): string[] {
  const nic = ['user', 'model=open_eth', 'net=192.168.1.0/24', 'host=192.168.1.1', 'dhcpstart=192.168.1.100'];
  if (!internet) nic.push('restrict=on');
  nic.push(`hostfwd=tcp:127.0.0.1:${webPort}-:80`);
  return ['-nic', nic.join(',')];
}

/** One running QEMU instance: the child process plus the sockets it connects back to. */
interface Session {
  child: ChildProcess;
  servers: net.Server[];
  sockets: net.Socket[];
  dir: string;
  qmp: net.Socket | null;
  serial: net.Socket | null;
  bridge: net.Socket | null;
}

export interface NodeHostOptions {
  qemuDir?: string;
  icountShift?: number | 'auto';
}

/**
 * Starts QEMU as a child process. UART0, the QMP control channel and the GPIO bridge are TCP connections QEMU
 * opens to listeners owned by this host (client-mode chardevs), so no fixed ports are needed.
 */
export class NodeEsp32Host implements Esp32Host {
  private session: Session | null = null;
  private generation = 0;
  private paused = false;
  private pendingWrites: Uint8Array[] = [];
  private pendingBridge: Uint8Array[] = [];
  private readonly serialListeners: ((bytes: Uint8Array) => void)[] = [];
  private readonly bridgeListeners: ((bytes: Uint8Array) => void)[] = [];
  private readonly statusListeners: ((available: boolean) => void)[] = [];
  private readonly errorListeners: ((message: string) => void)[] = [];
  private readonly networkListeners: ((info: Esp32NetworkInfo) => void)[] = [];

  constructor(private readonly options: NodeHostOptions = {}) {}

  onSerial(listener: (bytes: Uint8Array) => void): void {
    this.serialListeners.push(listener);
  }

  onBridge(listener: (bytes: Uint8Array) => void): void {
    this.bridgeListeners.push(listener);
  }

  onBridgeStatus(listener: (available: boolean) => void): void {
    this.statusListeners.push(listener);
  }

  onError(listener: (message: string) => void): void {
    this.errorListeners.push(listener);
  }

  onNetwork(listener: (info: Esp32NetworkInfo) => void): void {
    this.networkListeners.push(listener);
  }

  start(firmware: Uint8Array, machine: Esp32Machine, options: Esp32StartOptions): void {
    this.stop();
    const generation = ++this.generation;
    this.launch(firmware, machine, options, generation).catch((err) => {
      if (generation === this.generation) this.fail(err instanceof Error ? err.message : String(err));
    });
  }

  write(bytes: Uint8Array): void {
    const serial = this.session?.serial;
    if (serial) serial.write(bytes);
    else if (this.session) this.pendingWrites.push(bytes);
  }

  sendBridge(bytes: Uint8Array): void {
    const bridge = this.session?.bridge;
    if (bridge) bridge.write(bytes);
    else if (this.session) this.pendingBridge.push(bytes);
  }

  pause(): void {
    this.paused = true;
    this.sendQmp('stop');
  }

  resume(): void {
    this.paused = false;
    this.sendQmp('cont');
  }

  stop(): void {
    this.generation++;
    this.pendingWrites = [];
    this.pendingBridge = [];
    this.paused = false;
    const session = this.session;
    this.session = null;
    if (!session) return;
    liveProcesses.delete(session.child);
    session.child.kill();
    for (const socket of session.sockets) socket.destroy();
    for (const server of session.servers) server.close();
    void rm(session.dir, { recursive: true, force: true }).catch(() => undefined);
  }

  private async launch(firmware: Uint8Array, machine: Esp32Machine, options: Esp32StartOptions, generation: number): Promise<void> {
    const qemuDir = this.options.qemuDir ?? findQemuDir();
    if (!qemuDir) {
      throw new Error(
        t(
          'QEMU bulunamadı (tools/qemu-esp32-custom ya da tools/qemu-esp32).',
          'QEMU not found (tools/qemu-esp32-custom or tools/qemu-esp32).',
        ),
      );
    }
    const bridged = qemuHasBridge(qemuDir);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arduino-sim-esp32-'));
    const image = path.join(dir, 'flash.bin');
    await writeFile(image, firmware);

    const servers = [net.createServer(), net.createServer(), ...(bridged ? [net.createServer()] : [])];
    const [serialServer, qmpServer, bridgeServer] = servers;
    const [serialPort, qmpPort, bridgePort] = await Promise.all(servers.map(listen));
    const webPort = options.network ? await freePort() : 0;
    if (generation !== this.generation) {
      for (const server of servers) server.close();
      await rm(dir, { recursive: true, force: true });
      return;
    }

    const gpio = GPIO_DEVICES[machine];
    const bridgeArgs = bridged
      ? [
          '-icount', `shift=${this.options.icountShift ?? DEFAULT_ICOUNT_SHIFT}`,
          '-chardev', `socket,id=simgpio,host=127.0.0.1,port=${bridgePort},nodelay=on`,
          // Long form: the short `driver.prop=value` splits at the first dot, which breaks `esp32.gpio`.
          '-global', `driver=${gpio},property=sim-bridge,value=simgpio`,
          '-global', `driver=${gpio},property=sim-quantum-ns,value=${Math.round(options.quantumNs)}`,
        ]
      : [];
    // snapshot=on keeps NVS/flash writes of the sketch out of the image file.
    const child = spawn(
      qemuExecutable(qemuDir, machine),
      [
        '-display', 'none',
        '-monitor', 'none',
        '-machine', machine,
        '-drive', `file=${image},if=mtd,format=raw,snapshot=on`,
        '-serial', `tcp:127.0.0.1:${serialPort}`,
        '-chardev', `socket,id=qmp,host=127.0.0.1,port=${qmpPort}`,
        '-mon', 'chardev=qmp,mode=control',
        ...bridgeArgs,
        ...(options.network ? networkArgs(options.network.internet, webPort) : ['-nic', 'none']),
      ],
      { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true },
    );
    liveProcesses.add(child);
    const session: Session = { child, servers, sockets: [], dir, qmp: null, serial: null, bridge: null };
    this.session = session;
    for (const listener of this.statusListeners) listener(bridged);
    if (webPort) for (const listener of this.networkListeners) listener({ webPort });

    let stderr = '';
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', (err) => this.sessionFailed(session, generation, err.message));
    child.on('exit', (code) => {
      liveProcesses.delete(child);
      if (code) {
        this.sessionFailed(
          session,
          generation,
          t(
            `QEMU ${code} koduyla çıktı. ${stderr.trim().slice(-300)}`,
            `QEMU exited with code ${code}. ${stderr.trim().slice(-300)}`,
          ),
        );
      }
    });

    serialServer.once('connection', (socket) => {
      session.serial = socket;
      session.sockets.push(socket);
      socket.on('data', (data) => {
        if (generation === this.generation) for (const listener of this.serialListeners) listener(new Uint8Array(data));
      });
      socket.on('error', () => undefined);
      for (const bytes of this.pendingWrites) socket.write(bytes);
      this.pendingWrites = [];
    });
    qmpServer.once('connection', (socket) => {
      session.qmp = socket;
      session.sockets.push(socket);
      socket.on('error', () => undefined);
      socket.write('{"execute":"qmp_capabilities"}\n');
      if (this.paused) this.sendQmp('stop');
    });
    bridgeServer?.once('connection', (socket) => {
      session.bridge = socket;
      session.sockets.push(socket);
      socket.setNoDelay(true);
      socket.on('data', (data) => {
        if (generation === this.generation) for (const listener of this.bridgeListeners) listener(new Uint8Array(data));
      });
      socket.on('error', () => undefined);
      for (const bytes of this.pendingBridge) socket.write(bytes);
      this.pendingBridge = [];
    });
  }

  private sendQmp(command: string): void {
    this.session?.qmp?.write(`{"execute":"${command}"}\n`);
  }

  private sessionFailed(session: Session, generation: number, message: string): void {
    if (generation !== this.generation || this.session !== session) return;
    this.fail(message);
  }

  private fail(message: string): void {
    this.stop();
    for (const listener of this.errorListeners) listener(message);
  }
}
