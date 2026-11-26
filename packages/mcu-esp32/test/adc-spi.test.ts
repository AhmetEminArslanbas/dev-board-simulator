import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { NS_PER_MS, Part, Pin, Simulation, SpiTarget } from '@sim/core';
import { ESP32_DEVKIT, Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host, findQemuDir, qemuHasBridge } from '@sim/mcu-esp32/node';
import { Max7219, Potentiometer } from '@sim/parts';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';
import { adcMilliVolts, adcRawFromVoltage } from '../src/adc';

const qemuDir = findQemuDir();
const bridged = !!qemuDir && qemuHasBridge(qemuDir);
if (!bridged) console.warn('ESP32 ADC/SPI testleri atlandı: köprülü QEMU yok (tools/build-qemu.ps1).');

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

/** Waits for `count` complete serial lines after the current end of `read()` and returns the last one. */
async function nextLine(sim: Simulation, read: () => string, count = 5): Promise<string> {
  const mark = read().length;
  const lines = () => read().slice(mark).split('\n').slice(0, -1);
  await runUntil(sim, () => lines().length >= count);
  return lines()[count - 1];
}

const ADC_SKETCH = `
void setup() {
  Serial.begin(115200);
  analogRead(35);  // the first read sets the channel up with the global attenuation
  analogSetPinAttenuation(35, ADC_0db);
  Serial.println("ready");
}
void loop() {
  Serial.printf("a=%d,%d b=%d c=%d,%d\\n", analogRead(34), analogReadMilliVolts(34), analogRead(35),
                analogRead(25), analogReadMilliVolts(25));
  delay(20);
}
`;

const SPI_SKETCH = `
#include <SPI.h>
void setup() {
  Serial.begin(115200);
  pinMode(5, OUTPUT);
  digitalWrite(5, HIGH);
  SPI.begin(18, 19, 23);
  SPI.beginTransaction(SPISettings(4000000, MSBFIRST, SPI_MODE0));
  digitalWrite(5, LOW);
  uint8_t a = SPI.transfer(0x9F);
  uint16_t w = SPI.transfer16(0x1234);
  uint8_t buf[100];
  for (int i = 0; i < 100; i++) buf[i] = i;
  SPI.transferBytes(buf, buf, 100);
  uint32_t sum = 0;
  for (int i = 0; i < 100; i++) sum += buf[i] * (i + 1);
  const uint8_t tail[3] = {0xAA, 0xBB, 0xCC};
  SPI.writeBytes(tail, 3);
  digitalWrite(5, HIGH);
  SPI.endTransaction();
  SPI.beginTransaction(SPISettings(1000000, LSBFIRST, SPI_MODE0));
  digitalWrite(5, LOW);
  uint8_t l = SPI.transfer(0x03);
  digitalWrite(5, HIGH);
  SPI.endTransaction();
  Serial.printf("a=%02X w=%04X sum=%u l=%02X\\n", a, w, sum, l);
  Serial.println("done");
}
void loop() { delay(100); }
`;

/** Records the bytes it receives while selected and answers each with the byte + 1. */
class EchoTarget extends Part implements SpiTarget {
  readonly mosi: Pin = this.addPin('MOSI');
  readonly miso: Pin = this.addPin('MISO');
  readonly sck: Pin = this.addPin('SCK');
  readonly cs: Pin = this.addPin('CS');
  readonly received: number[] = [];
  selects = 0;

  constructor(id: string) {
    super(id, 'echo-spi');
  }

  spiSelect(): void {
    this.selects++;
  }

  spiTransfer(byte: number): number {
    this.received.push(byte);
    return (byte + 1) & 0xff;
  }

  spiDeselect(): void {}
}

describe('ESP32 ADC characteristic', () => {
  it('inverts the core calibration curve within one count', () => {
    for (const atten of [0, 1, 2, 3]) {
      for (const unit of [1, 2]) {
        for (let raw = 0; raw <= 4095; raw += 97) {
          expect(Math.abs(adcRawFromVoltage(adcMilliVolts(raw, atten, unit) / 1000, atten, unit) - raw)).toBeLessThanOrEqual(1);
        }
      }
    }
    expect(adcRawFromVoltage(0, 3)).toBe(0);
    expect(adcRawFromVoltage(3.3, 3)).toBe(4095);
  });
});

describe.skipIf(!bridged)('ESP32 ADC + SPI bridge (patched QEMU)', () => {
  beforeAll(() => {
    setEsp32HostFactory(() => new NodeEsp32Host({ qemuDir: qemuDir!, icountShift: 3 }));
  });

  it('reads net voltages with analogRead / analogReadMilliVolts on ADC1 and ADC2 at 11 dB and 0 dB', async () => {
    const bin = await compile(ADC_SKETCH);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    const pot = sim.addPart(new Potentiometer('pot', 10_000, 0));
    sim.addPart(new Potentiometer('low', 10_000, 0.15));
    for (const p of ['pot', 'low']) {
      sim.connect('esp.3V3', `${p}.VCC`);
      sim.connect('esp.GND.1', `${p}.GND`);
    }
    sim.connect('esp.D34', 'pot.SIG');
    sim.connect('esp.D25', 'pot.SIG');
    sim.connect('esp.D35', 'low.SIG');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    esp.loadProgram(bin);
    await runUntil(sim, () => serial.includes('ready'));

    const read = async (position: number) => {
      pot.setValue(position);
      const line = await nextLine(sim, () => serial);
      const m = /a=(\d+),(\d+) b=(\d+) c=(\d+),(\d+)/.exec(line);
      if (!m) throw new Error(`Beklenmeyen satır: ${line}`);
      const [adc1, mv1, raw0db, adc2, mv2] = m.slice(1).map(Number);
      return { adc1, mv1, raw0db, adc2, mv2 };
    };
    const zero = await read(0);
    expect(zero.adc1).toBeLessThanOrEqual(5);
    expect(zero.adc2).toBeLessThanOrEqual(5);
    const half = await read(0.5);
    expect(half.adc1).toBeGreaterThan(1800);
    expect(half.adc1).toBeLessThan(1950);
    expect(Math.abs(half.mv1 - 1650)).toBeLessThan(1650 * 0.05);
    expect(Math.abs(half.adc2 - half.adc1)).toBeLessThan(40);
    expect(Math.abs(half.mv2 - 1650)).toBeLessThan(1650 * 0.05);
    // 0 dB: 0.15 * 3.3 V = 0.495 V of a ~1.04 V range.
    expect(half.raw0db).toBeGreaterThan(1700);
    expect(half.raw0db).toBeLessThan(1880);
    const full = await read(1);
    expect(full.adc1).toBe(4095);
    expect(full.mv1).toBeGreaterThan(3100);
    expect(sim.circuit.getDiagnostics().map((d) => d.key)).toContain('esp:adc-full-34');
  }, 180_000);

  it('sends SPI.transfer / transferBytes / writeBytes to the selected target and returns its MISO bytes', async () => {
    const bin = await compile(SPI_SKETCH);
    const sim = new Simulation();
    const esp = sim.addPart(new Esp32Board('esp', ESP32_DEVKIT));
    boards.push(esp);
    const target = sim.addPart(new EchoTarget('echo'));
    sim.connect('esp.D18', 'echo.SCK');
    sim.connect('esp.D23', 'echo.MOSI');
    sim.connect('esp.D19', 'echo.MISO');
    sim.connect('esp.D5', 'echo.CS');
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    esp.loadProgram(bin);
    await runUntil(sim, () => serial.includes('done'));

    // transfer16 goes out MSB first; sum of (i + 1)^2 for the echoed 0..99; LSB first: 0x03 arrives as 0xC0.
    expect(serial).toContain('a=A0 w=1335 sum=338350 l=83');
    const counting = Array.from({ length: 100 }, (_, i) => i);
    expect(target.received).toEqual([0x9f, 0x12, 0x34, ...counting, 0xaa, 0xbb, 0xcc, 0xc0]);
    expect(target.selects).toBe(2);
  }, 180_000);

  it('draws the potentiometer reading on a MAX7219 over VSPI (examples/esp32-adc-spi)', async () => {
    const project = loadProjectDir('examples/esp32-adc-spi');
    const bin = await compile(project.sketches.esp32);
    const sim = buildSimulation(project);
    const esp = sim.getPart('esp32') as Esp32Board;
    boards.push(esp);
    const max = sim.getPart('max1') as Max7219;
    let serial = '';
    esp.onSerial((b) => (serial += String.fromCharCode(b)));
    loadFirmware(sim, 'esp32', bin);
    await runUntil(sim, () => serial.includes('ready'));
    const line = await nextLine(sim, () => serial, 3);

    // 1.65 V reads ~1872: map(1872, 0, 4095, 0, 64) = 29 dots, i.e. 3 full rows + 5 dots from the bottom.
    expect(line).toMatch(/^raw=18\d\d mV=1[67]\d\d/);
    expect(max.rows(0)).toEqual([0, 0, 0, 0, 0xf8, 0xff, 0xff, 0xff]);
    expect(max.getState().intensity).toEqual([4]);
  }, 180_000);
});
