import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, NS_PER_US, Simulation } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { ESP32C3_DEVKIT, ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { PushButton, Resistor } from '@sim/parts';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP32 GPIO testleri atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

const cli = new ArduinoCli(defaultCliOptions());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function compile(code: string, fqbn: string): Promise<{ bin?: Uint8Array; hex?: string }> {
  const result = await compileWithLibraries(cli, { code, fqbn });
  if (!result.success) throw new Error(`Compile failed:\n${result.output}`);
  return result;
}

const GPIO_SKETCH = `
volatile unsigned long presses = 0;
unsigned long lastToggle = 0, lastPulse = 0, reported = 0;
bool ledOn = false;
void IRAM_ATTR onPress() { presses++; }
void setup() {
  Serial.begin(115200);
  pinMode(23, OUTPUT);
  pinMode(18, OUTPUT);
  pinMode(4, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(4), onPress, FALLING);
  Serial.println("ready");
}
void loop() {
  unsigned long now = millis();
  if (now - lastToggle >= 250) { lastToggle = now; ledOn = !ledOn; digitalWrite(23, ledOn); }
  if (now - lastPulse >= 50) {
    lastPulse = now;
    noInterrupts();
    digitalWrite(18, HIGH); delayMicroseconds(100); digitalWrite(18, LOW);
    interrupts();
  }
  if (presses != reported) { reported = presses; Serial.print("presses="); Serial.println(reported); }
  Serial.flush();
}
`;

const HANDSHAKE_ESP = `
void setup() {
  Serial.begin(115200);
  pinMode(18, OUTPUT);
  pinMode(19, INPUT);
  digitalWrite(18, HIGH);
  Serial.println("esp: request");
}
void loop() {
  if (digitalRead(19) == HIGH) { Serial.println("esp: ack"); while (true) delay(100); }
}
`;

const HANDSHAKE_UNO = `
void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT);
  pinMode(3, OUTPUT);
}
void loop() {
  if (digitalRead(2) == HIGH) { digitalWrite(3, HIGH); }
}
`;

const boards: Esp32Board[] = [];
afterEach(() => {
  for (const board of boards.splice(0)) board.shutdown();
});

/** QEMU follows the simulation (grants), so the simulation is pushed ahead in steps alongside the wall clock. */
async function runUntil(sim: Simulation, done: () => boolean, timeoutMs = 40_000): Promise<void> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) throw new Error('Zaman aşımı');
    sim.runFor(20 * NS_PER_MS);
    await sleep(5);
  }
}

describe.skipIf(!bridged)('ESP32 GPIO bridge (patched QEMU)', () => {
  beforeAll(() => {
    // A fixed shift makes the timing independent of host load (`auto` re-tunes it; see DEFAULT_ICOUNT_SHIFT).
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir!, icountShift: 3 }));
  });

  it('drives outputs with exact timing and sees INPUT_PULLUP + FALLING interrupts', async () => {
    const { bin } = await compile(GPIO_SKETCH, ESP32_DEVKIT.fqbn);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    const button = sim.addPart(new PushButton('btn', { bounce: false }));
    sim.connect('esp.D4', 'btn.1.l');
    sim.connect('btn.2.r', 'esp.GND.1');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    const blink: number[] = [];
    const pulse: { t: number; high: boolean }[] = [];
    esp.pin('D23').onChange(() => blink.push(sim.now));
    esp.pin('D18').onChange((p) => pulse.push({ t: sim.now, high: p.voltage > 1.65 }));
    esp.loadProgram(bin!);

    await runUntil(sim, () => serial.includes('ready') && blink.length >= 6);
    expect(esp.gpioBridged).toBe(true);
    // A pulled-up open button reads HIGH: no interrupt yet.
    expect(esp.pin('D4').voltage).toBeGreaterThan(3);
    expect(serial).not.toContain('presses=');

    const periods = blink.slice(1).map((t, i) => (t - blink[i]) / NS_PER_MS);
    for (const period of periods.slice(1)) expect(Math.abs(period - 250)).toBeLessThan(2.5);

    const widths: number[] = [];
    for (let i = 0; i + 1 < pulse.length; i++) {
      if (pulse[i].high && !pulse[i + 1].high) widths.push((pulse[i + 1].t - pulse[i].t) / NS_PER_US);
    }
    console.log(`widths ${widths.slice(0, 12).map((w) => w.toFixed(1)).join(', ')} us; periods ${periods.map((p) => p.toFixed(2)).join(', ')}`);
    expect(widths.length).toBeGreaterThan(3);
    for (const width of widths) expect(Math.abs(width - 100)).toBeLessThan(3);

    button.press();
    await runUntil(sim, () => serial.includes('presses=1'));
    button.release();
    sim.runFor(50 * NS_PER_MS);
    button.press();
    await runUntil(sim, () => serial.includes('presses=2'));
    console.log(`blink periods ${periods.map((p) => p.toFixed(2)).join(', ')} ms; pulse ${widths.slice(0, 4).map((w) => w.toFixed(1)).join(', ')} us`);
  }, 180_000);

  it('ESP32-C3: blinks an output and reads a pulled-up button', async () => {
    const code = `
      void setup() { Serial.begin(115200); pinMode(5, OUTPUT); pinMode(4, INPUT_PULLUP); }
      unsigned long last = 0; bool on = false, was = false;
      void loop() {
        if (millis() - last >= 100) { last = millis(); on = !on; digitalWrite(5, on); }
        bool pressed = digitalRead(4) == LOW;
        if (pressed != was) { was = pressed; Serial.println(pressed ? "pressed" : "released"); }
        delay(1);
      }`;
    const { bin } = await compile(code, ESP32C3_DEVKIT.fqbn);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32C3_DEVKIT));
    boards.push(esp);
    const button = sim.addPart(new PushButton('btn', { bounce: false }));
    sim.connect('esp.GPIO4', 'btn.1.l');
    sim.connect('btn.2.r', 'esp.GND.1');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    const edges: number[] = [];
    esp.pin('GPIO5').onChange(() => edges.push(sim.now));
    esp.loadProgram(bin!);
    await runUntil(sim, () => edges.length >= 8);
    const periods = edges.slice(-4).map((t, i, a) => (i ? (t - a[i - 1]) / NS_PER_MS : 100));
    for (const period of periods) expect(Math.abs(period - 100)).toBeLessThan(2);
    button.press();
    await runUntil(sim, () => serial.includes('pressed'));
  }, 180_000);

  it('handshakes with an Arduino Uno over wires (3.3 V out, divided 5 V in)', async () => {
    const [{ bin }, { hex }] = await Promise.all([compile(HANDSHAKE_ESP, ESP32_DEVKIT.fqbn), compile(HANDSHAKE_UNO, ARDUINO_UNO.fqbn)]);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    sim.addPart(new Resistor('r1', 1000));
    sim.addPart(new Resistor('r2', 2000));
    sim.connect('esp.D18', 'uno.2');
    sim.connect('uno.3', 'r1.1');
    sim.connect('r1.2', 'esp.D19');
    sim.connect('esp.D19', 'r2.1');
    sim.connect('r2.2', 'esp.GND.1');
    sim.connect('esp.GND.2', 'uno.GND.1');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    uno.loadProgram(hex!);
    esp.loadProgram(bin!);

    await runUntil(sim, () => serial.includes('esp: ack'));
    expect(serial).toContain('esp: request');
    expect(esp.pin('D19').voltage).toBeGreaterThan(3.2);
    expect(esp.pin('D19').voltage).toBeLessThan(3.6);
    expect(sim.circuit.getDiagnostics().some((w) => w.key.includes('overvoltage'))).toBe(false);
  }, 180_000);
});
