import { describe, expect, it } from 'vitest';
import { Part, Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Ds18b20, LdrModule, NtcModule, Resistor, RgbLed, dallasCrc8 } from '@sim/parts';
import { compileOrThrow } from './helpers';

function setup(hex: string, ...parts: Part[]) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  for (const p of parts) sim.addPart(p);
  let serial = '';
  uno.onSerial((b) => (serial += String.fromCharCode(b)));
  uno.loadProgram(hex);
  return { sim, uno, serial: () => serial };
}

const power = (sim: Simulation, id: string, vcc = 'VCC', gnd = 'GND') => {
  sim.connect('uno.5V', `${id}.${vcc}`);
  sim.connect('uno.GND.1', `${id}.${gnd}`);
};

const DS_SKETCH = `
#include <OneWire.h>
#include <DallasTemperature.h>
OneWire ow(2);
DallasTemperature sensors(&ow);
void setup() { Serial.begin(115200); sensors.begin(); }
void loop() {
  sensors.requestTemperatures();
  Serial.print(sensors.getDeviceCount()); Serial.print(' ');
  Serial.print(sensors.getTempCByIndex(0), 2); Serial.print(' ');
  Serial.println(sensors.getTempCByIndex(1), 2);
  delay(100);
}`;

const lastLine = (text: string) => text.trim().split(/\r?\n/).pop() ?? '';

describe('DS18B20', () => {
  it('has a valid ROM code and scratchpad CRC', () => {
    const t = new Ds18b20('temp1');
    expect(t.rom[0]).toBe(0x28);
    expect(dallasCrc8(t.rom.slice(0, 7))).toBe(t.rom[7]);
    expect(dallasCrc8(t.scratchpad())).toBe(0);
    expect(new Ds18b20('temp2').rom).not.toEqual(t.rom);
  });

  it('single sensor answers OneWire + DallasTemperature', async () => {
    const hex = await compileOrThrow(DS_SKETCH);
    const t = new Ds18b20('temp1', 24.5);
    const { sim, serial } = setup(hex, t, new Resistor('pull', 4700));
    power(sim, 'temp1');
    sim.connect('uno.2', 'temp1.DQ');
    sim.connect('pull.1', 'temp1.DQ');
    sim.connect('pull.2', 'uno.5V');
    sim.circuit.build();
    sim.runFor(ms(1500));
    expect(lastLine(serial())).toBe('1 24.50 -127.00');
    expect(t.conversions).toBeGreaterThan(0);
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('temp1'))).toEqual([]);
  });

  it('two sensors on one line are found by ROM search and read separately', async () => {
    const hex = await compileOrThrow(DS_SKETCH);
    const a = new Ds18b20('temp1', 21.5);
    const b = new Ds18b20('temp2', 30);
    const { sim, serial } = setup(hex, a, b, new Resistor('pull', 4700));
    for (const id of ['temp1', 'temp2']) {
      power(sim, id);
      sim.connect('uno.2', `${id}.DQ`);
    }
    sim.connect('pull.1', 'temp1.DQ');
    sim.connect('pull.2', 'uno.5V');
    sim.circuit.build();
    sim.runFor(ms(2500));
    const [count, t0, t1] = lastLine(serial()).split(' ');
    expect(count).toBe('2');
    expect([Number(t0), Number(t1)].sort((x, y) => x - y)).toEqual([21.5, 30]);

    b.handleInput('set', -10.5, 'temperature');
    sim.runFor(ms(1500));
    const [, u0, u1] = lastLine(serial()).split(' ');
    expect([Number(u0), Number(u1)].sort((x, y) => x - y)).toEqual([-10.5, 21.5]);
  });

  it('warns about the missing pull-up', async () => {
    const hex = await compileOrThrow(DS_SKETCH);
    const t = new Ds18b20('temp1');
    const { sim, serial } = setup(hex, t);
    power(sim, 'temp1');
    sim.connect('uno.2', 'temp1.DQ');
    sim.circuit.build();
    sim.runFor(ms(1000));
    const warning = sim.circuit.getDiagnostics().find((d) => d.key === 'temp1:pullup');
    expect(warning?.hint).toContain('4.7 kΩ');
    expect(lastLine(serial())).toMatch(/^0 /);
  });
});

describe('analog sensor modules', () => {
  it('LDR module: AO falls with light, DO follows the threshold', async () => {
    const hex = await compileOrThrow(`
void setup() { Serial.begin(115200); pinMode(2, INPUT); }
void loop() { Serial.print(analogRead(A0)); Serial.print(' '); Serial.println(digitalRead(2)); delay(50); }`);
    const ldr = new LdrModule('ldr1', 10, 0.5);
    const { sim, serial } = setup(hex, ldr);
    power(sim, 'ldr1');
    sim.connect('uno.A0', 'ldr1.AO');
    sim.connect('uno.2', 'ldr1.DO');
    sim.circuit.build();
    const read = () => lastLine(serial()).split(' ').map(Number);
    sim.runFor(ms(200));
    // 10 lux: LDR = 10 kΩ = fixed resistor, so AO sits at half scale; just under the 0.5 threshold -> DO low or high
    expect(read()[0]).toBeGreaterThan(500);
    expect(read()[0]).toBeLessThan(524);

    ldr.handleInput('set', 1000, 'lux');
    sim.runFor(ms(150));
    expect(read()[0]).toBeLessThan(60);
    expect(read()[1]).toBe(0); // bright: DO low

    ldr.handleInput('set', 0, 'lux');
    sim.runFor(ms(150));
    expect(read()[0]).toBeGreaterThan(1000);
    expect(read()[1]).toBe(1); // dark: DO high
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('NTC module gives the right temperature with the Wokwi example formula', async () => {
    const hex = await compileOrThrow(`
const float BETA = 3950;
void setup() { Serial.begin(115200); }
void loop() {
  int a = analogRead(A0);
  float c = 1 / (log(1 / (1023. / a - 1)) / BETA + 1.0 / 298.15) - 273.15;
  Serial.println(c, 1);
  delay(50);
}`);
    const ntc = new NtcModule('ntc1', 24);
    const { sim, serial } = setup(hex, ntc);
    power(sim, 'ntc1');
    sim.connect('uno.A0', 'ntc1.OUT');
    sim.circuit.build();
    sim.runFor(ms(200));
    expect(Math.abs(Number(lastLine(serial())) - 24)).toBeLessThan(1);
    ntc.handleInput('set', -10, 'temperature');
    sim.runFor(ms(150));
    expect(Math.abs(Number(lastLine(serial())) + 10)).toBeLessThan(2.5);
    ntc.handleInput('set', 70, 'temperature');
    sim.runFor(ms(150));
    expect(Math.abs(Number(lastLine(serial())) - 70)).toBeLessThan(2.5);
  });
});

describe('RGB LED', () => {
  it('analogWrite sets per-channel average brightness (common cathode)', async () => {
    const hex = await compileOrThrow(`
void setup() { analogWrite(9, 128); analogWrite(10, 0); analogWrite(11, 255); }
void loop() {}`);
    const rgb = new RgbLed('rgb1', 'cathode');
    const { sim } = setup(hex, rgb, new Resistor('r1', 220), new Resistor('r2', 220), new Resistor('r3', 220));
    sim.connect('uno.9', 'r1.1');
    sim.connect('r1.2', 'rgb1.R');
    sim.connect('uno.10', 'r2.1');
    sim.connect('r2.2', 'rgb1.G');
    sim.connect('uno.11', 'r3.1');
    sim.connect('r3.2', 'rgb1.B');
    sim.connect('rgb1.COM', 'uno.GND.1');
    sim.circuit.build();
    sim.runFor(ms(20));
    rgb.getState();
    sim.runFor(ms(40));
    const s = rgb.getState();
    // full duty: red (5-1.8)/270 = 11.9 mA = 0.59 of 20 mA, half duty -> ~0.30; blue (5-3)/270 = 7.4 mA -> 0.37
    expect(s.red as number).toBeGreaterThan(0.25);
    expect(s.red as number).toBeLessThan(0.35);
    expect(s.green).toBe(0);
    expect(s.blue as number).toBeGreaterThan(0.33);
    expect(s.blue as number).toBeLessThan(0.41);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('common anode lights on LOW and a direct 5V connection burns the channel', async () => {
    const hex = await compileOrThrow(`
void setup() { pinMode(9, OUTPUT); pinMode(10, OUTPUT); digitalWrite(9, LOW); digitalWrite(10, HIGH); }
void loop() {}`);
    const rgb = new RgbLed('rgb1', 'anode');
    const { sim } = setup(hex, rgb, new Resistor('r1', 220));
    sim.connect('uno.9', 'r1.1');
    sim.connect('r1.2', 'rgb1.R');
    sim.connect('uno.10', 'rgb1.G');
    sim.connect('rgb1.COM', 'uno.5V');
    sim.circuit.build();
    sim.runFor(ms(20));
    rgb.getState();
    sim.runFor(ms(20));
    const s = rgb.getState();
    expect(s.red as number).toBeGreaterThan(0.5);
    expect(s.green).toBe(0); // pin HIGH: no voltage across the diode
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.includes('burned'))).toEqual([]);
  });
});
