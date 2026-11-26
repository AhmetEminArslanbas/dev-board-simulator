import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Simulation } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP-NOW QEMU testi atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const boards: Esp32Board[] = [];
const serials: Record<string, string> = {};
afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 120_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) {
      throw new Error(`Zaman aşımı; seri çıktıların sonu:\n${Object.entries(serials).map(([id, s]) => `[${id}] ${s.slice(-400)}`).join('\n')}`);
    }
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

async function startExample(name: string) {
  const project = loadProjectDir(`examples/${name}`);
  const sim = buildSimulation(project);
  const result: Record<string, Esp32Board> = {};
  for (const id of ['sender', 'receiver']) {
    const build = await compileWithLibraries(cli, { code: project.sketches[id], fqbn: ESP32_DEVKIT.fqbn });
    if (!build.success || !build.bin) throw new Error(`${id} compile failed:\n${build.output}`);
    const esp = sim.getPart(id) as Esp32Board;
    boards.push(esp);
    serials[id] = '';
    esp.onSerial((b) => (serials[id] += String.fromCharCode(b)));
    loadFirmware(sim, id, build.bin);
    result[id] = esp;
  }
  return { sim, sender: result.sender, receiver: result.receiver };
}

describe.skipIf(!bridged)('ESP32 ESP-NOW (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir! }));
  });

  it('sends the potentiometer value and reports delivery, then fails out of range (examples/esp32-espnow)', async () => {
    const { sim, sender, receiver } = await startExample('esp32-espnow');
    await runUntil(sim, () => /Received: \d+\r?\n/.test(serials.receiver) && /Delivery: OK\r?\n/.test(serials.sender));
    expect(serials.receiver).toContain('Receiver MAC: 24:0A:C4:AC:66:70');
    expect((receiver.getState().espnow as { received: number }).received).toBeGreaterThan(0);

    sender.handleInput('set', 2000, 'extraDistance');
    const before = serials.sender.length;
    await runUntil(sim, () => /Delivery: FAIL\r?\n/.test(serials.sender.slice(before)));
    expect(sim.circuit.getDiagnostics().some((w) => w.key.includes('espnow-range'))).toBe(true);
  }, 600_000);
});
