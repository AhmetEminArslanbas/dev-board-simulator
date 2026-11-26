import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Simulation } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('Bluetooth QEMU testi atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const boards: Esp32Board[] = [];
let serial = '';
afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 120_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) throw new Error(`Zaman aşımı; seri çıktının sonu:\n${serial.slice(-600)}`);
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

describe.skipIf(!bridged)('ESP32 BluetoothSerial (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir! }));
  });

  it('phone sends "on": LED lights and the reply reaches the phone (examples/esp32-bluetooth-serial)', async () => {
    const project = loadProjectDir('examples/esp32-bluetooth-serial');
    const sim = buildSimulation(project);
    const build = await compileWithLibraries(cli, { code: project.sketches.esp, fqbn: ESP32_DEVKIT.fqbn });
    if (!build.success || !build.bin) throw new Error(`compile failed:\n${build.output}`);
    const esp = sim.getPart('esp') as Esp32Board;
    boards.push(esp);
    serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp', build.bin);

    const lines = () => (sim.getPart('phone').getState().lines as string[]) ?? [];
    await runUntil(sim, () => /LED on\r?\n/.test(serial) && lines().includes('LED is on'));
    expect(serial).toContain('Bluetooth ready: ESP32-Sim');
    expect(serial).toContain('Phone connected');
    // LED brightness is averaged since the previous getState(): start a fresh window.
    sim.getPart('led').getState();
    sim.runFor(50 * NS_PER_MS);
    expect(sim.getPart('led').getState().brightness as number).toBeGreaterThan(0.1);
  }, 600_000);
});
