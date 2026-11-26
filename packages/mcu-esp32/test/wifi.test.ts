import { lookup } from 'node:dns/promises';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Simulation } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP32 WiFi testleri atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const boards: Esp32Board[] = [];
let currentSerial = '';
afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 90_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) throw new Error(`Zaman aşımı; seri çıktının sonu:
${currentSerial.slice(-600)}`);
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

/** Keeps the simulation running while `work` (e.g. an HTTP request from the host) is in flight. */
async function runWhile<T>(sim: Simulation, work: Promise<T>): Promise<T> {
  let done = false;
  const result = work.finally(() => (done = true));
  await runUntil(sim, () => done);
  return result;
}

async function startExample(name: string) {
  const project = loadProjectDir(`examples/${name}`);
  const result = await compileWithLibraries(cli, { code: project.sketches.esp32, fqbn: ESP32_DEVKIT.fqbn });
  if (!result.success || !result.bin) throw new Error(`Compile failed:\n${result.output}`);
  const sim = buildSimulation(project);
  const esp = sim.getPart('esp32') as Esp32Board;
  boards.push(esp);
  let serial = '';
  esp.onSerial((b) => (currentSerial = serial += String.fromCharCode(b)));
  loadFirmware(sim, 'esp32', result.bin);
  return { sim, esp, serial: () => serial };
}

/** LED brightness averaged over the next 200 ms (3.3 V + 220 Ω gives ~0.28 when fully on). */
async function ledBrightness(sim: Simulation): Promise<number> {
  const led = sim.getPart('led')!;
  led.getState();
  const until = sim.now + 200 * NS_PER_MS;
  await runUntil(sim, () => sim.now >= until);
  return Number(led.getState().brightness);
}

describe.skipIf(!bridged)('ESP32 virtual WiFi (patched QEMU)', () => {
  let online = false;
  beforeAll(async () => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir! }));
    online = await lookup('example.com').then(
      () => true,
      () => false,
    );
  });

  it('connects, fetches a page and follows the signal slider (examples/esp32-wifi-http)', async () => {
    const { sim, esp, serial } = await startExample('esp32-wifi-http');
    await runUntil(sim, () => /MAC: [0-9A-F:]+\r?\n/.test(serial()));
    expect(serial()).toMatch(/IP: 192\.168\.1\.\d+/);
    expect(serial()).toMatch(/MAC: 24:0A:C4(:[0-9A-F]{2}){3}/);
    expect(esp.getState().wifiSsid).toBe('HomeWiFi');
    if (online) {
      await runUntil(sim, () => /HTTP [^\n]*\n/.test(serial()));
      expect(serial()).toMatch(/HTTP 200, \d+ bytes, title: Example Domain/);
    }
    await runUntil(sim, () => /RSSI: -5\d dBm/.test(serial()));
    expect(await ledBrightness(sim)).toBeGreaterThan(0.2);

    esp.handleInput('set', -100, 'wifiRssi');
    await runUntil(sim, () => serial().includes('WiFi lost'));
    expect(await ledBrightness(sim)).toBeLessThan(0.1);

    esp.handleInput('set', -70, 'wifiRssi');
    const before = serial().length;
    await runUntil(sim, () => /RSSI: -7\d dBm/.test(serial().slice(before)));
    expect(await ledBrightness(sim)).toBeGreaterThan(0.2);
  }, 300_000);

  it('serves its web page to the host through the forwarded port (examples/esp32-webserver)', async () => {
    const { sim, esp, serial } = await startExample('esp32-webserver');
    await runUntil(sim, () => serial().includes('server started'));
    const port = Number(esp.getState().webPort);
    expect(port).toBeGreaterThan(0);
    expect(sim.circuit.getDiagnostics().some((w) => w.message.includes(`http://127.0.0.1:${port}/`))).toBe(true);

    const page = await runWhile(sim, fetch(`http://127.0.0.1:${port}/`).then((r) => r.text()));
    expect(page).toMatch(/Potansiyometre: <b>\d+<\/b>/);
    expect(await ledBrightness(sim)).toBeLessThan(0.1);

    const status = await runWhile(sim, fetch(`http://127.0.0.1:${port}/led?on=1`, { redirect: 'manual' }).then((r) => r.status));
    expect(status).toBe(303);
    expect(serial()).toContain('LED on');
    expect(await ledBrightness(sim)).toBeGreaterThan(0.2);
  }, 300_000);
});
