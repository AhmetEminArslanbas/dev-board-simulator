import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Part, Pin, Simulation, UartRx, UartTx } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { NeoPixel } from '@sim/parts';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP32 UART/RMT testleri atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function compile(code: string): Promise<Uint8Array> {
  const result = await compileWithLibraries(cli, { code, fqbn: ESP32_DEVKIT.fqbn });
  if (!result.success || !result.bin) throw new Error(`Compile failed:\n${result.output}`);
  return result.bin;
}

const boards: Esp32Board[] = [];
afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 60_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) throw new Error('Zaman aşımı');
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

/** A bare wire end for test instruments. */
class Probe extends Part {
  readonly io: Pin = this.addPin('IO');

  constructor(id: string) {
    super(id, 'probe');
  }
}

function startBoard(sim: Simulation, bin: Uint8Array): { esp: Esp32Board; serial: () => string } {
  const esp = sim.getPart('esp') as Esp32Board;
  boards.push(esp);
  let text = '';
  esp.onSerial((b) => (text += String.fromCharCode(b)));
  esp.loadProgram(bin);
  return { esp, serial: () => text };
}

const UART_SKETCH = `
String line;
unsigned long last = 0;
void setup() {
  Serial.begin(115200);
  Serial2.begin(9600, SERIAL_8N1, 16, 17);    // IO_MUX pins of UART2
  Serial1.begin(115200, SERIAL_8N1, 26, 25);  // GPIO matrix
  Serial.println("ready");
}
void loop() {
  if (millis() - last >= 40) {
    last = millis();
    Serial2.print("A9600\\n");
    Serial1.print("B115200\\n");
  }
  while (Serial2.available()) {
    char c = Serial2.read();
    if (c == '\\n') { Serial.println("got:" + line); line = ""; }
    else line += c;
  }
}
`;

const NEOPIXEL_SKETCH = `
#include <Adafruit_NeoPixel.h>
Adafruit_NeoPixel strip(8, 4, NEO_GRB + NEO_KHZ800);
const uint32_t COLORS[8] = {0xFF0000, 0x00FF00, 0x0000FF, 0xFFFFFF, 0x102030, 0x800080, 0x00FFFF, 0x000000};
void setup() {
  Serial.begin(115200);
  strip.begin();
  for (int i = 0; i < 8; i++) strip.setPixelColor(i, COLORS[i]);
  strip.show();
  delay(5);
  Serial.println("done");
}
void loop() { delay(100); }
`;

/** 200 symbols at 1 us per tick: HIGH 30..49 us, LOW 20..26 us. */
const RMT_SYMBOLS = Array.from({ length: 200 }, (_, i) => ({ high: 30 + (i % 20), low: 20 + (i % 7) }));
const RMT_SKETCH = `
rmt_data_t data[200];
void setup() {
  Serial.begin(115200);
  rmtInit(5, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_1, 1000000);
  for (int i = 0; i < 200; i++) {
    data[i].level0 = 1; data[i].duration0 = 30 + i % 20;
    data[i].level1 = 0; data[i].duration1 = 20 + i % 7;
  }
  delay(10);
  uint32_t t0 = micros();
  bool ok = rmtWrite(5, data, 200, RMT_WAIT_FOR_EVER);
  uint32_t dt = micros() - t0;
  Serial.printf("ok=%d dt=%u\\n", ok, dt);
}
void loop() { delay(100); }
`;

describe.skipIf(!bridged)('ESP32 UART1/2 + RMT bridge (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir!, icountShift: 3 }));
  });

  it('plays Serial2 (9600, IO_MUX) and Serial1 (115200, GPIO matrix) on their TX pins and reads Serial2 RX', async () => {
    const bin = await compile(UART_SKETCH);
    const sim = new Simulation();
    sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    const tx2 = sim.addPart(new Probe('tx2'));
    const tx1 = sim.addPart(new Probe('tx1'));
    const rx2 = sim.addPart(new Probe('rx2'));
    sim.connect('esp.TX2', 'tx2.IO');
    sim.connect('esp.D25', 'tx1.IO');
    sim.connect('esp.RX2', 'rx2.IO');
    let slow = '';
    let fast = '';
    const rxSlow = new UartRx(sim, tx2.io, 9600, (b) => (slow += String.fromCharCode(b)), 3.3);
    const rxFast = new UartRx(sim, tx1.io, 115200, (b) => (fast += String.fromCharCode(b)), 3.3);
    const { serial } = startBoard(sim, bin);
    await runUntil(sim, () => serial().includes('ready') && slow.includes('A9600\n') && fast.includes('B115200\n'));
    await runUntil(sim, () => slow.split('A9600\n').length > 3 && fast.split('B115200\n').length > 3);

    expect(slow).toContain('A9600\nA9600\nA9600\n');
    expect(fast).toContain('B115200\nB115200\nB115200\n');
    expect(rxSlow.framingErrors + rxFast.framingErrors).toBe(0);

    const sender = new UartTx(sim, rx2.io, 9600, 3.3, 100);
    sender.idle();
    for (const c of 'ping 123\n') sender.send(c.charCodeAt(0));
    await runUntil(sim, () => serial().includes('got:ping 123'));
  }, 240_000);

  it('passes the NMEA sentences of a NEO-6M to the sketch (examples/esp32-gps-uart)', async () => {
    const project = loadProjectDir('examples/esp32-gps-uart');
    const bin = await compile(project.sketches.esp32);
    const sim = buildSimulation(project);
    const esp = sim.getPart('esp32') as Esp32Board;
    boards.push(esp);
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp32', bin);
    await runUntil(sim, () => /\$GPRMC[^\r\n]*\r?\n/.test(serial), 120_000);

    const rmc = /\$GPRMC,([^\r\n]*)\*([0-9A-F]{2})/.exec(serial);
    expect(rmc).not.toBeNull();
    expect(rmc![1]).toMatch(/^\d{6}\.00,A,4100\.49200,N,02858\.70400,E,/);
    expect(serial).toMatch(/\$GPGGA,\d{6}\.00,4100\.49200,N,02858\.70400,E,1,08,/);
  }, 240_000);

  it('shows the colours Adafruit_NeoPixel sends over the RMT on an 8-LED strip', async () => {
    const bin = await compile(NEOPIXEL_SKETCH);
    const sim = new Simulation();
    sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    const strip = sim.addPart(new NeoPixel('strip', 'neopixel-matrix', 8, 8));
    sim.connect('esp.VIN', 'strip.VCC');
    sim.connect('esp.GND.1', 'strip.GND');
    sim.connect('esp.D4', 'strip.DIN');
    const { serial } = startBoard(sim, bin);
    // The serial monitor is not time-stamped: the simulation may still trail QEMU when "done" arrives.
    await runUntil(sim, () => serial().includes('done'));
    await runUntil(sim, () => strip.color(0).r > 0, 20_000);

    const expected = [0xff0000, 0x00ff00, 0x0000ff, 0xffffff, 0x102030, 0x800080, 0x00ffff, 0x000000];
    expected.forEach((rgb, i) => expect(strip.color(i)).toEqual({ r: rgb >> 16, g: (rgb >> 8) & 0xff, b: rgb & 0xff }));
  }, 240_000);

  it('lights the rainbow strip of examples/esp32-neopixel', async () => {
    const project = loadProjectDir('examples/esp32-neopixel');
    const bin = await compile(project.sketches.esp32);
    const sim = buildSimulation(project);
    const esp = sim.getPart('esp32') as Esp32Board;
    boards.push(esp);
    const strip = sim.getPart('strip1') as NeoPixel;
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp32', bin);
    await runUntil(sim, () => serial.includes('ready'));
    await runUntil(sim, () => strip.color(7).r + strip.color(7).g + strip.color(7).b > 0, 20_000);

    const colors = Array.from({ length: 8 }, (_, i) => strip.color(i));
    for (const c of colors) expect(c.r + c.g + c.b).toBeGreaterThan(0);
    expect(new Set(colors.map((c) => `${c.r},${c.g},${c.b}`)).size).toBeGreaterThan(4);
  }, 240_000);

  it('plays rmtWrite symbols with their durations and returns after them (±5%)', async () => {
    const bin = await compile(RMT_SKETCH);
    const sim = new Simulation();
    sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    const probe = sim.addPart(new Probe('probe'));
    sim.connect('esp.D5', 'probe.IO');
    const edges: { t: number; high: boolean }[] = [];
    let level = false;
    probe.io.onChange(() => {
      const high = probe.io.isHigh(3.3, level);
      if (high === level) return;
      level = high;
      edges.push({ t: sim.now, high });
    });
    const { serial } = startBoard(sim, bin);
    await runUntil(sim, () => /dt=\d+/.test(serial()) && edges.length >= 2 * RMT_SYMBOLS.length);

    const totalUs = RMT_SYMBOLS.reduce((sum, s) => sum + s.high + s.low, 0);
    const m = /ok=(\d) dt=(\d+)/.exec(serial())!;
    expect(m[1]).toBe('1');
    expect(Math.abs(Number(m[2]) - totalUs) / totalUs).toBeLessThan(0.05);

    const rises = edges.filter((e) => e.high);
    expect(rises.length).toBe(RMT_SYMBOLS.length);
    const highs = rises.map((r) => (edges[edges.indexOf(r) + 1].t - r.t) / 1000);
    highs.forEach((us, i) => expect(us).toBeCloseTo(RMT_SYMBOLS[i].high, 3));
    const lows = rises.slice(1).map((r, i) => (r.t - edges[edges.indexOf(rises[i]) + 1].t) / 1000);
    console.log('DEBUG lows', lows.map((us, i) => [i, us, RMT_SYMBOLS[i].low]).filter(([, a, b]) => Math.abs(a - b) > 0.01));
    const lastFall = edges[edges.length - 1].t;
    const playedUs = (lastFall - rises[0].t) / 1000 + RMT_SYMBOLS[RMT_SYMBOLS.length - 1].low;
    expect(playedUs).toBeCloseTo(totalUs, 3);
  }, 240_000);
});
