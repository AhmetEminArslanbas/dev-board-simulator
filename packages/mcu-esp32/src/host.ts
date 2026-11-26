import { t } from '@sim/core';

/** Which QEMU system emulates the board: Xtensa for the ESP32, RISC-V for the ESP32-C3. */
export type Esp32Machine = 'esp32' | 'esp32c3';

export interface Esp32StartOptions {
  /** Virtual-time interval of the bridge's SYNC heartbeat (ns). */
  quantumNs: number;
  /** Virtual network (QEMU user-mode NAT behind the OpenCores Ethernet the WiFi library drives). */
  network?: { internet: boolean };
}

export interface Esp32NetworkInfo {
  /** Host TCP port forwarded to the board's port 80 (127.0.0.1). */
  webPort: number;
}

/** Connection to one emulated ESP32; the QEMU process lives behind it (in Node directly, in the app via IPC). */
export interface Esp32Host {
  /** Boots `firmware` (a 4 MB merged flash image). Fire-and-forget: failures arrive through `onError`. */
  start(firmware: Uint8Array, machine: Esp32Machine, options: Esp32StartOptions): void;
  /** Bytes for UART0 (`Serial`). */
  write(bytes: Uint8Array): void;
  /** Frames for the GPIO bridge (see `bridge-protocol.ts`). */
  sendBridge(bytes: Uint8Array): void;
  /** Freezes the emulated CPU (QMP `stop`). */
  pause(): void;
  resume(): void;
  /** Kills the QEMU process; the host can be started again. */
  stop(): void;
  onSerial(listener: (bytes: Uint8Array) => void): void;
  /** Raw bridge byte stream from QEMU (arbitrary chunking). */
  onBridge(listener: (bytes: Uint8Array) => void): void;
  /** Reported once per start: whether this QEMU build has the GPIO bridge. */
  onBridgeStatus(listener: (available: boolean) => void): void;
  onError(listener: (message: string) => void): void;
  /** Reported once per start when the virtual network is up. */
  onNetwork?(listener: (info: Esp32NetworkInfo) => void): void;
}

export type Esp32HostFactory = (boardId: string) => Esp32Host;

let hostFactory: Esp32HostFactory | null = null;

/** The environment (CLI/tests: Node host, app worker: IPC host) decides how boards reach QEMU. */
export function setEsp32HostFactory(factory: Esp32HostFactory | null): void {
  hostFactory = factory;
}

export function createEsp32Host(boardId: string): Esp32Host {
  if (!hostFactory) {
    throw new Error(
      t(
        'ESP32 için QEMU bağlantısı (host) kurulmamış: setEsp32HostFactory çağrılmalı.',
        'QEMU host connection for ESP32 is not configured: setEsp32HostFactory must be called.',
      ),
    );
  }
  return hostFactory(boardId);
}
