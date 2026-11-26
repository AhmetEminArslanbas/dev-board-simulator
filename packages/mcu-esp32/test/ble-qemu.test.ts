import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Simulation } from '@sim/core';
import { ESP32C3_DEVKIT, ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('BLE QEMU testi atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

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

describe.skipIf(!bridged)('ESP32 BLE (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir! }));
  });

  it('phone connects, receives the notify lines and "led on" lights the LED (examples/esp32-ble-uart)', async () => {
    const project = loadProjectDir('examples/esp32-ble-uart');
    const sim = buildSimulation(project);
    const build = await compileWithLibraries(cli, { code: project.sketches.esp, fqbn: ESP32_DEVKIT.fqbn });
    if (!build.success || !build.bin) throw new Error(`compile failed:\n${build.output}`);
    const esp = sim.getPart('esp') as Esp32Board;
    boards.push(esp);
    serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp', build.bin);

    const phone = sim.getPart('phone');
    const lines = () => (phone.getState().lines as string[]) ?? [];
    await runUntil(sim, () => /Phone connected\r?\n/.test(serial) && /Notify: pot=\d+\r?\n/.test(serial) && lines().some((l) => /^pot=\d+$/.test(l)));
    expect(serial).toContain('BLE ready: ESP32-Sim-BLE');
    expect(phone.getState().connected).toBe(true);
    expect(phone.getState().deviceName).toBe('ESP32-Sim-BLE');

    phone.handleInput('text', undefined, 'send', 'led on');
    await runUntil(sim, () => /LED on\r?\n/.test(serial));
    // LED brightness is averaged since the previous getState(): start a fresh window.
    sim.getPart('led').getState();
    sim.runFor(50 * NS_PER_MS);
    expect(sim.getPart('led').getState().brightness as number).toBeGreaterThan(0.1);

    phone.handleInput('text', undefined, 'send', 'led off');
    await runUntil(sim, () => /LED off\r?\n/.test(serial));
  }, 600_000);

  it('restarts advertising in onDisconnect: the phone comes back after the link was cut', async () => {
    const project = loadProjectDir('examples/esp32-ble-uart');
    const sim = buildSimulation(project);
    const build = await compileWithLibraries(cli, { code: project.sketches.esp, fqbn: ESP32_DEVKIT.fqbn });
    if (!build.success || !build.bin) throw new Error(`compile failed:\n${build.output}`);
    const esp = sim.getPart('esp') as Esp32Board;
    boards.push(esp);
    serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp', build.bin);

    const phone = sim.getPart('phone');
    await runUntil(sim, () => /Phone connected\r?\n/.test(serial));
    phone.handleInput('set', 300, 'extraDistance');
    await runUntil(sim, () => /Phone disconnected\r?\n/.test(serial));
    expect(phone.getState().connected).toBe(false);
    phone.handleInput('set', 0, 'extraDistance');
    await runUntil(sim, () => phone.getState().connected === true);
    expect(sim.circuit.getDiagnostics().map((d) => d.key)).not.toContain('esp:ble-readvertise');
  }, 600_000);

  it('compiles the same sketch for the ESP32-C3 (NimBLE configuration)', async () => {
    const project = loadProjectDir('examples/esp32-ble-uart');
    const build = await compileWithLibraries(cli, { code: project.sketches.esp, fqbn: ESP32C3_DEVKIT.fqbn });
    if (!build.success) throw new Error(`compile failed:\n${build.output}`);
    expect(build.success).toBe(true);
  }, 600_000);
});
