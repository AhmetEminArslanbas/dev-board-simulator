import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Simulation } from '@sim/core';
import { ESP32C3_DEVKIT, ESP32_DEVKIT, Esp32Board, Esp32Spec, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir } from '@sim/mcu-esp32/node';

const qemuDir = findQemuDir();
if (!qemuDir) console.warn('ESP32 testleri atlandı: QEMU bulunamadı (tools/qemu-esp32).');

const SKETCH = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../examples/esp32-hello/sketch.ino'), 'utf8');
const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function compile(spec: Esp32Spec): Promise<Uint8Array> {
  const result = await compileWithLibraries(cli, { code: SKETCH, fqbn: spec.fqbn });
  if (!result.success || !result.bin) throw new Error(`Compile failed:\n${result.output}`);
  return result.bin;
}

const boards: Esp32Board[] = [];

function boot(spec: Esp32Spec, image: Uint8Array) {
  const sim = new Simulation();
  const board = sim.addPart(new Esp32Board('esp', spec));
  boards.push(board);
  let text = '';
  board.onSerial((byte) => (text += String.fromCharCode(byte)));
  board.loadProgram(image);
  /** QEMU runs in real time, so the simulation is advanced alongside the wall clock until `done` holds. */
  const waitFor = async (done: (serial: string) => boolean, timeoutMs = 25_000): Promise<void> => {
    const started = performance.now();
    while (!done(text)) {
      if (performance.now() - started > timeoutMs) throw new Error(`Zaman aşımı; seri çıktı:\n${text}`);
      sim.runFor(10 * NS_PER_MS);
      await sleep(10);
    }
  };
  return { sim, board, serial: () => text, waitFor };
}

const times = (text: string): number[] => [...text.matchAll(/^t=(\d+)/gm)].map((m) => Number(m[1]));

afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

describe.skipIf(!qemuDir)('ESP32 (QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir! }));
  });

  describe.each([
    ['ESP32', ESP32_DEVKIT],
    ['ESP32-C3', ESP32C3_DEVKIT],
  ])('%s', (_name, spec) => {
    let image: Uint8Array;
    beforeAll(async () => {
      image = await compile(spec);
    }, 600_000);

    it('prints hello and a growing millis() counter', async () => {
      const { sim, board, waitFor, serial } = boot(spec, image);
      let helloAt = -1;
      board.onSerial(() => {
        if (helloAt < 0 && serial().includes('hello\r\n')) helloAt = sim.now;
      });
      await waitFor((s) => times(s).length >= 2);
      expect(serial()).toContain('hello\r\n');
      // shift=auto once climbed to 1 us per instruction: setup() came after ~3 s of virtual time (NVS init spins).
      expect(helloAt / NS_PER_MS, serial()).toBeLessThan(1500);
      const [first, second] = times(serial());
      expect(second, serial()).toBeGreaterThan(first);
      expect(second - first).toBeLessThan(1500);
    });

    it('echoes serial input back', async () => {
      const { board, waitFor } = boot(spec, image);
      await waitFor((s) => s.includes('hello'));
      board.serialWrite('ping\n');
      await waitFor((s) => s.includes('echo:ping'));
    });

    it('stops the QEMU process on shutdown and restarts on reset', async () => {
      const { board, waitFor, serial } = boot(spec, image);
      await waitFor((s) => s.includes('hello'));
      board.shutdown();
      const length = serial().length;
      await sleep(1200);
      expect(serial().length).toBe(length);
      board.reset();
      await waitFor((s) => (s.match(/hello/g) ?? []).length >= 2);
    });
  });

  it('freezes the CPU while paused (QMP stop) and continues on resume', async () => {
    const image = await compile(ESP32C3_DEVKIT);
    const { board, waitFor, serial } = boot(ESP32C3_DEVKIT, image);
    await waitFor((s) => times(s).length >= 2);
    board.setPaused(true);
    await sleep(300); // lines already in flight
    const frozen = serial().length;
    await sleep(1500);
    expect(serial().length).toBe(frozen);
    board.setPaused(false);
    await waitFor((s) => s.length > frozen);
  }, 600_000);
});
