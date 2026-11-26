import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, NS_PER_US, Simulation } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { Bme280, LcdI2c, Led, Resistor } from '@sim/parts';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP32 LEDC/I2C testleri atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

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

async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 40_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) throw new Error('Zaman aşımı');
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

const PWM_SKETCH = `
void setup() {
  Serial.begin(115200);
  analogWrite(23, 64);
  Serial.println("pwm64");
}
int phase = 0;
void loop() {
  if (phase == 0 && millis() > 300) { phase = 1; analogWrite(23, 192); Serial.println("pwm192"); }
  if (phase == 1 && millis() > 500) { phase = 2; analogWrite(23, 255); Serial.println("full"); }
  delay(5);
}
`;

const SERVO_SKETCH = `
void setup() {
  Serial.begin(115200);
  ledcAttach(18, 50, 12);
  Serial.println("servo");
}
bool wide = false;
void loop() {
  wide = !wide;
  ledcWrite(18, wide ? 410 : 205);
  delay(15);
}
`;
const I2C_SKETCH = `
#include <Wire.h>
#include <Adafruit_BMP280.h>
#include <LiquidCrystal_I2C.h>
Adafruit_BMP280 bmp;
LiquidCrystal_I2C lcd(0x27, 16, 2);
void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  Wire.beginTransmission(0x50);
  Serial.printf("nack=%d\\n", Wire.endTransmission());
  Wire.beginTransmission(0x76);
  Wire.write(0xD0);
  Wire.endTransmission(false);
  Wire.requestFrom(0x76, 1);
  Serial.printf("id=0x%02X\\n", Wire.read());
  if (!bmp.begin(0x76)) Serial.println("bmp fail");
  else Serial.printf("T=%.1f\\n", bmp.readTemperature());
  lcd.init();
  lcd.backlight();
  lcd.print("ESP32 I2C");
  Serial.println("done");
}
void loop() { delay(100); }
`;

/** Rising-to-rising periods with their high time, from a list of level changes. */
function cycles(edges: { t: number; high: boolean }[]): { period: number; duty: number }[] {
  const out: { period: number; duty: number }[] = [];
  for (let i = 0; i + 2 < edges.length; i++) {
    const [rise, fall, next] = [edges[i], edges[i + 1], edges[i + 2]];
    if (!rise.high || fall.high || !next.high) continue;
    out.push({ period: next.t - rise.t, duty: (fall.t - rise.t) / (next.t - rise.t) });
  }
  return out;
}

describe.skipIf(!bridged)('ESP32 LEDC + I2C bridge (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir!, icountShift: 3 }));
  });

  it('replays analogWrite as real 1 kHz edges with the right duty, constant at 100 %', async () => {
    const bin = await compile(PWM_SKETCH);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    sim.addPart(new Resistor('r1', 220));
    sim.addPart(new Led('led'));
    sim.connect('esp.D23', 'r1.1');
    sim.connect('r1.2', 'led.A');
    sim.connect('led.C', 'esp.GND.1');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    const edges: { t: number; high: boolean }[] = [];
    esp.pin('D23').onChange((p) => {
      const high = p.voltage > 1.65;
      if (!edges.length || edges[edges.length - 1].high !== high) edges.push({ t: sim.now, high });
    });
    esp.loadProgram(bin);

    // Serial runs ahead of the simulation (QEMU leads by up to one grant window), so wait in simulation time.
    await runUntil(sim, () => serial.includes('full'));
    const fullAt = sim.now;
    await runUntil(sim, () => sim.now - fullAt > 100 * NS_PER_MS);

    const near = (c: { period: number; duty: number }, duty: number) =>
      Math.abs(c.period - NS_PER_MS) < NS_PER_US && Math.abs(c.duty - duty) < 0.001;
    const all = cycles(edges);
    // Cycles cut by a duty change are irregular; everything else is exactly 1 ms at 25 % or 75 %.
    const regular = all.filter((c) => near(c, 0.25) || near(c, 0.75));
    console.log(`${all.length} cycles, e.g. ${regular.slice(0, 2).map((c) => `${(c.period / NS_PER_US).toFixed(1)} us ${(c.duty * 100).toFixed(2)} %`).join(', ')}`);
    expect(all.length - regular.length).toBeLessThanOrEqual(2);
    expect(regular.map((c) => (c.duty < 0.5 ? 'q' : 't')).join('')).toMatch(/^q{100,}t{50,}$/);
    // 100 %: a constant HIGH after the last edge.
    const last = edges[edges.length - 1];
    expect(last.high).toBe(true);
    expect(sim.now - last.t).toBeGreaterThan(50 * NS_PER_MS);
    expect(esp.pin('D23').voltage).toBeGreaterThan(1.65);
  }, 180_000);

  it('applies a new duty at the next period start: 15 ms updates keep a 50 Hz servo signal at 20 ms', async () => {
    const bin = await compile(SERVO_SKETCH);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    const edges: { t: number; high: boolean }[] = [];
    esp.pin('D18').onChange((p) => {
      const high = p.voltage > 1.65;
      if (!edges.length || edges[edges.length - 1].high !== high) edges.push({ t: sim.now, high });
    });
    esp.loadProgram(bin);
    await runUntil(sim, () => serial.includes('servo') && cycles(edges).length >= 20);
    const all = cycles(edges).slice(1);
    for (const c of all) expect(Math.abs(c.period - 20 * NS_PER_MS)).toBeLessThan(NS_PER_US);
    // 205/4096 and 410/4096 of 20 ms: about 1 ms and 2 ms pulses, both seen.
    const widths = new Set(all.map((c) => Math.round(c.duty * 20)));
    expect([...widths].sort()).toEqual([1, 2]);
  }, 180_000);
  it('runs Wire against BMP280 + LCD targets on the SDA/SCL nets and NACKs a missing address', async () => {
    const bin = await compile(I2C_SKETCH);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    const bmp = sim.addPart(new Bme280('bmp', 'bmp280', 0x76, 21.5));
    const lcd = sim.addPart(new LcdI2c('lcd', 0x27));
    for (const part of ['bmp', 'lcd']) {
      sim.connect('esp.D21', `${part}.SDA`);
      sim.connect('esp.D22', `${part}.SCL`);
    }
    sim.connect('esp.3V3', 'bmp.VCC');
    sim.connect('esp.GND.1', 'bmp.GND');
    sim.connect('bmp.GND', 'bmp.SDO');
    sim.connect('esp.VIN', 'lcd.VCC');
    sim.connect('esp.GND.2', 'lcd.GND');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    esp.loadProgram(bin);

    await runUntil(sim, () => serial.includes('done'));
    expect(serial).toContain('nack=2');
    expect(serial).toContain('id=0x58');
    expect(serial).toContain(`T=${bmp.temperature.toFixed(1)}`);
    const chars = lcd.getState().characters as number[];
    expect(String.fromCharCode(...chars.slice(0, 16)).trimEnd()).toBe('ESP32 I2C');
  }, 180_000);
});
