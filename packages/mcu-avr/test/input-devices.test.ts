import { describe, expect, it } from 'vitest';
import { Part, Simulation, ms, seconds } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { buildSimulation, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';
import {
  AnalogJoystick,
  DipSwitch8,
  GasSensor,
  IrReceiver,
  IrRemote,
  Ky040,
  Led,
  LedBarGraph,
  MembraneKeypad,
  RainSensor,
  Resistor,
  SlideSwitch,
  SoilMoistureSensor,
  SoundSensor,
} from '@sim/parts';
import { compileOrThrow } from './helpers';

function setup(hex: string | null, ...parts: Part[]) {
  const sim = new Simulation();
  const uno = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
  for (const p of parts) sim.addPart(p);
  let serial = '';
  uno.onSerial((b) => (serial += String.fromCharCode(b)));
  if (hex) uno.loadProgram(hex);
  return { sim, uno, serial: () => serial };
}

const power = (sim: Simulation, id: string, vcc = 'VCC', gnd = 'GND') => {
  sim.connect('uno.5V', `${id}.${vcc}`);
  sim.connect('uno.GND.1', `${id}.${gnd}`);
};

const lastLine = (text: string) => text.trim().split(/\r?\n/).pop() ?? '';
const nums = (text: string) => lastLine(text).split(' ').map(Number);

describe('KY-040 rotary encoder', () => {
  it('Encoder library counts 5 CW + 2 CCW detents as 3, and SW reads LOW while pressed', async () => {
    const hex = await compileOrThrow(`
#include <Encoder.h>
Encoder enc(3, 2);
void setup() { Serial.begin(115200); pinMode(4, INPUT); }
void loop() {
  Serial.print(enc.read() / 4); Serial.print(' '); Serial.println(digitalRead(4));
  delay(20);
}`);
    const encoder = new Ky040('enc1');
    const { sim, serial } = setup(hex, encoder);
    power(sim, 'enc1');
    sim.connect('uno.2', 'enc1.CLK');
    sim.connect('uno.3', 'enc1.DT');
    sim.connect('uno.4', 'enc1.SW');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(nums(serial())).toEqual([0, 1]);

    for (let i = 0; i < 5; i++) encoder.handleInput('set', 1, 'rotate');
    for (let i = 0; i < 2; i++) encoder.handleInput('set', -1, 'rotate');
    sim.runFor(ms(200));
    expect(nums(serial())[0]).toBe(3);
    expect(encoder.detents).toBe(3);

    encoder.handleInput('press');
    sim.runFor(ms(60));
    expect(nums(serial())[1]).toBe(0);
    encoder.handleInput('release');
    sim.runFor(ms(60));
    expect(nums(serial())[1]).toBe(1);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('warns when the module has no VCC', async () => {
    const encoder = new Ky040('enc1');
    const { sim } = setup(null, encoder);
    sim.connect('uno.GND.1', 'enc1.GND');
    sim.circuit.build();
    sim.runFor(ms(50));
    expect(sim.circuit.getDiagnostics().some((d) => d.key === 'enc1:unpowered')).toBe(true);
  });
});

describe('analog joystick', () => {
  const sketch = (selMode: string) => `
void setup() { Serial.begin(115200); pinMode(4, ${selMode}); }
void loop() {
  Serial.print(analogRead(A0)); Serial.print(' '); Serial.print(analogRead(A1)); Serial.print(' '); Serial.println(digitalRead(4));
  delay(30);
}`;

  it('rests near 512, reaches both ends and SEL is active low with INPUT_PULLUP', async () => {
    const hex = await compileOrThrow(sketch('INPUT_PULLUP'));
    const joy = new AnalogJoystick('joy1');
    const { sim, serial } = setup(hex, joy);
    power(sim, 'joy1');
    sim.connect('uno.A0', 'joy1.HORZ');
    sim.connect('uno.A1', 'joy1.VERT');
    sim.connect('uno.4', 'joy1.SEL');
    sim.circuit.build();
    sim.runFor(ms(400));
    const [h0, v0, s0] = nums(serial());
    expect(Math.abs(h0 - 512)).toBeLessThan(4);
    expect(Math.abs(v0 - 512)).toBeLessThan(4);
    expect(s0).toBe(1);

    joy.handleInput('set', 1, 'x');
    joy.handleInput('set', -1, 'y');
    sim.runFor(ms(100));
    const [h1, v1] = nums(serial());
    expect(h1).toBeGreaterThan(1018);
    expect(v1).toBeLessThan(6);

    joy.handleInput('set', -1, 'x');
    sim.runFor(ms(100));
    expect(nums(serial())[0]).toBeLessThan(6);

    joy.handleInput('press');
    sim.runFor(ms(60));
    expect(nums(serial())[2]).toBe(0);
    joy.handleInput('release');
    sim.runFor(ms(60));
    expect(nums(serial())[2]).toBe(1);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('warns that SEL needs INPUT_PULLUP when the pin is left as a plain input', async () => {
    const hex = await compileOrThrow(sketch('INPUT'));
    const joy = new AnalogJoystick('joy1');
    const { sim } = setup(hex, joy);
    power(sim, 'joy1');
    sim.connect('uno.A0', 'joy1.HORZ');
    sim.connect('uno.A1', 'joy1.VERT');
    sim.connect('uno.4', 'joy1.SEL');
    sim.circuit.build();
    sim.runFor(ms(500));
    const warning = sim.circuit.getDiagnostics().find((d) => d.key === 'joy1:sel-floating');
    expect(warning?.hint).toContain('INPUT_PULLUP');
  });
});

describe('membrane keypad', () => {
  it('Keypad library reads "7" and "#"', async () => {
    const hex = await compileOrThrow(`
#include <Keypad.h>
char keys[4][4] = {{'1','2','3','A'},{'4','5','6','B'},{'7','8','9','C'},{'*','0','#','D'}};
byte rowPins[4] = {9, 8, 7, 6};
byte colPins[4] = {5, 4, 3, 2};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);
void setup() { Serial.begin(115200); }
void loop() { char k = keypad.getKey(); if (k) Serial.print(k); }`);
    const pad = new MembraneKeypad('keypad1');
    const { sim, serial } = setup(hex, pad);
    [9, 8, 7, 6].forEach((pin, i) => sim.connect(`uno.${pin}`, `keypad1.R${i + 1}`));
    [5, 4, 3, 2].forEach((pin, i) => sim.connect(`uno.${pin}`, `keypad1.C${i + 1}`));
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(serial()).toBe('');

    pad.handleInput('press', undefined, '2,0');
    sim.runFor(ms(150));
    pad.handleInput('release', undefined, '2,0');
    sim.runFor(ms(100));
    pad.handleInput('press', undefined, '3,2');
    sim.runFor(ms(150));
    pad.handleInput('release', undefined, '3,2');
    sim.runFor(ms(100));
    expect(serial()).toBe('7#');
    expect(pad.pressedKeys()).toEqual([]);
  });

  it('ghosting: three corners of a rectangle make the fourth key appear connected', async () => {
    const hex = await compileOrThrow(`
byte rowPins[4] = {9, 8, 7, 6};
byte colPins[4] = {5, 4, 3, 2};
void setup() {
  Serial.begin(115200);
  for (byte r = 0; r < 4; r++) pinMode(rowPins[r], INPUT_PULLUP);
  for (byte c = 0; c < 4; c++) pinMode(colPins[c], INPUT);
}
void loop() {
  pinMode(colPins[1], OUTPUT); digitalWrite(colPins[1], LOW);
  delay(2);
  byte mask = 0;
  for (byte r = 0; r < 4; r++) if (!digitalRead(rowPins[r])) mask |= 1 << r;
  pinMode(colPins[1], INPUT);
  Serial.println(mask);
  delay(30);
}`);
    const pad = new MembraneKeypad('keypad1');
    const { sim, serial } = setup(hex, pad);
    [9, 8, 7, 6].forEach((pin, i) => sim.connect(`uno.${pin}`, `keypad1.R${i + 1}`));
    [5, 4, 3, 2].forEach((pin, i) => sim.connect(`uno.${pin}`, `keypad1.C${i + 1}`));
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(Number(lastLine(serial()))).toBe(0);

    pad.handleInput('press', undefined, '0,1');
    sim.runFor(ms(100));
    expect(Number(lastLine(serial()))).toBe(0b0001);

    // keys (0,0) and (1,0) bridge column 0 to rows 0 and 1, so driving column 1 also pulls row 1 low: key (1,1) "ghosts"
    pad.handleInput('press', undefined, '0,0');
    pad.handleInput('press', undefined, '1,0');
    sim.runFor(ms(100));
    expect(Number(lastLine(serial()))).toBe(0b0011);
  });
});

describe('IR receiver and remote', () => {
  const IR_SKETCH = `
#include <IRremote.hpp>
void setup() { Serial.begin(115200); IrReceiver.begin(2, DISABLE_LED_FEEDBACK); }
void loop() {
  if (IrReceiver.decode()) {
    if (IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT) Serial.println("R");
    else { Serial.print(IrReceiver.decodedIRData.address, HEX); Serial.print(':'); Serial.println(IrReceiver.decodedIRData.command, HEX); }
    IrReceiver.resume();
  }
}`;

  it('IRremote decodes NEC commands (and repeat codes while held) from the remote', async () => {
    const hex = await compileOrThrow(IR_SKETCH);
    const rx = new IrReceiver('ir1');
    const remote = new IrRemote('remote1');
    const { sim, serial } = setup(hex, rx, remote);
    power(sim, 'ir1');
    sim.connect('uno.2', 'ir1.DAT');
    sim.circuit.build();
    // IRremote flags a frame as a repeat when it follows the previous one by less than ~100 ms, so let the line idle first
    sim.runFor(ms(200));
    expect(rx.dat.voltage).toBeGreaterThan(4.5);

    remote.handleInput('press', 0x42);
    sim.runFor(ms(120));
    remote.handleInput('release');
    sim.runFor(ms(100));
    expect(serial().trim().split(/\r?\n/)).toEqual(['0:42', 'R']);

    sim.runFor(ms(150));
    remote.handleInput('press', 0xa2);
    sim.runFor(ms(100));
    remote.handleInput('release');
    sim.runFor(ms(100));
    expect(serial().trim().split(/\r?\n/).slice(2)).toEqual(['0:A2']);
  });

  it('ignores a remote farther than 8 m and an unpowered receiver', () => {
    const rx = new IrReceiver('ir1');
    const remote = new IrRemote('remote1');
    const { sim } = setup(null, rx, remote);
    power(sim, 'ir1');
    sim.connect('uno.2', 'ir1.DAT');
    sim.circuit.build();
    remote.canvasPosition = { x: 1200, y: 0 };
    remote.handleInput('press', 0x30);
    sim.runFor(ms(100));
    expect(rx.received).toBe(0);
    remote.handleInput('release');
    remote.canvasPosition = { x: 600, y: 0 };
    remote.handleInput('press', 0x30);
    sim.runFor(ms(100));
    expect(rx.received).toBe(1);
  });
});

describe('slide switch and DIP switch', () => {
  it('slide switch joins the common pin to one end at a time; DIP switch closes its own pair', async () => {
    const hex = await compileOrThrow(`
void setup() { Serial.begin(115200); pinMode(2, INPUT_PULLUP); pinMode(3, INPUT_PULLUP); pinMode(4, INPUT_PULLUP); pinMode(5, INPUT_PULLUP); }
void loop() {
  Serial.print(digitalRead(2)); Serial.print(' '); Serial.print(digitalRead(3)); Serial.print(' ');
  Serial.print(digitalRead(4)); Serial.print(' '); Serial.println(digitalRead(5));
  delay(20);
}`);
    const slide = new SlideSwitch('sw1');
    const dip = new DipSwitch8('dip1', 0b100);
    const { sim, serial } = setup(hex, slide, dip);
    sim.connect('uno.GND.1', 'sw1.2');
    sim.connect('uno.2', 'sw1.1');
    sim.connect('uno.3', 'sw1.3');
    sim.connect('uno.GND.1', 'dip1.1a');
    sim.connect('uno.4', 'dip1.1b');
    sim.connect('uno.GND.1', 'dip1.3a');
    sim.connect('uno.5', 'dip1.3b');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(nums(serial())).toEqual([0, 1, 1, 0]);

    slide.handleInput('value', 1);
    dip.handleInput('set', 1, '1');
    dip.handleInput('set', 0, '3');
    sim.runFor(ms(100));
    expect(nums(serial())).toEqual([1, 0, 0, 1]);
    expect(dip.mask).toBe(0b001);
  });
});

describe('analog sensor modules', () => {
  it('soil, rain and sound modules: AO follows the live value, DO follows the comparator polarity', async () => {
    const hex = await compileOrThrow(`
void setup() { Serial.begin(115200); pinMode(2, INPUT); pinMode(3, INPUT); pinMode(4, INPUT); }
void loop() {
  Serial.print(analogRead(A0)); Serial.print(' '); Serial.print(digitalRead(2)); Serial.print(' ');
  Serial.print(analogRead(A1)); Serial.print(' '); Serial.print(digitalRead(3)); Serial.print(' ');
  Serial.print(analogRead(A2)); Serial.print(' '); Serial.println(digitalRead(4));
  delay(30);
}`);
    const soil = new SoilMoistureSensor('soil1', 0);
    const rain = new RainSensor('rain1', 0);
    const mic = new SoundSensor('mic1', 5);
    const { sim, serial } = setup(hex, soil, rain, mic);
    power(sim, 'soil1');
    power(sim, 'rain1');
    power(sim, 'mic1');
    sim.connect('uno.A0', 'soil1.AO');
    sim.connect('uno.2', 'soil1.DO');
    sim.connect('uno.A1', 'rain1.AO');
    sim.connect('uno.3', 'rain1.DO');
    sim.connect('uno.A2', 'mic1.AOUT');
    sim.connect('uno.4', 'mic1.DOUT');
    sim.circuit.build();
    sim.runFor(ms(300));
    let [soilAo, soilDo, rainAo, rainDo, micAo, micDo] = nums(serial());
    expect(soilAo).toBeGreaterThan(980); // dry soil: AO high, DO high
    expect(soilDo).toBe(1);
    expect(rainAo).toBeGreaterThan(980);
    expect(rainDo).toBe(1);
    expect(micAo).toBeLessThan(400);
    expect(micDo).toBe(0);

    soil.handleInput('set', 100, 'moisture');
    rain.handleInput('set', 100, 'wetness');
    mic.handleInput('set', 90, 'level');
    sim.runFor(ms(150));
    [soilAo, soilDo, rainAo, rainDo, micAo, micDo] = nums(serial());
    expect(soilAo).toBeLessThan(330);
    expect(soilDo).toBe(0);
    expect(rainAo).toBeLessThan(330);
    expect(rainDo).toBe(0);
    expect(micAo).toBeGreaterThan(800);
    expect(micDo).toBe(1);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('MQ-2 is unstable for 20 s after power-on, then DOUT goes LOW above the threshold', () => {
    const gas = new GasSensor('gas1', 200, 0.5);
    const { sim } = setup(null, gas);
    power(sim, 'gas1');
    sim.connect('uno.A0', 'gas1.AOUT');
    sim.circuit.build();
    sim.runFor(seconds(2));
    expect(gas.warmingUp).toBe(true);
    const clean = (gas.analog.voltage / 5) as number;
    expect(clean).toBeGreaterThan(0.2);
    sim.runFor(seconds(19));
    expect(gas.warmingUp).toBe(false);
    expect(gas.analog.voltage / 5).toBeCloseTo(0.12, 2);
    expect(gas.digital.voltage).toBeGreaterThan(4.5);

    gas.handleInput('set', 5000, 'ppm');
    sim.runFor(ms(50));
    expect(gas.analog.voltage / 5).toBeGreaterThan(0.7);
    expect(gas.digital.voltage).toBeLessThan(0.5);
  });
});

describe('LED bar graph', () => {
  it('lights only the driven segments; a missing resistor is reported', async () => {
    const hex = await compileOrThrow(`
void setup() { pinMode(2, OUTPUT); pinMode(3, OUTPUT); digitalWrite(2, HIGH); digitalWrite(3, LOW); }
void loop() {}`);
    const bar = new LedBarGraph('bar1', 'green');
    const r = new Resistor('r1', 220);
    const { sim } = setup(hex, bar, r);
    sim.connect('uno.2', 'r1.1');
    sim.connect('r1.2', 'bar1.A1');
    sim.connect('uno.3', 'bar1.A2');
    sim.connect('uno.GND.1', 'bar1.C1');
    sim.connect('uno.GND.1', 'bar1.C2');
    sim.circuit.build();
    sim.runFor(ms(50));
    const brightness = bar.getState().brightness as number[];
    sim.runFor(ms(50));
    const settled = bar.getState().brightness as number[];
    expect(brightness.length).toBe(10);
    expect(settled[0]).toBeGreaterThan(0.5);
    expect(settled.slice(1).every((b) => b === 0)).toBe(true);
    expect(sim.circuit.getDiagnostics()).toEqual([]);

    const direct = setup(hex, new LedBarGraph('bar1', 'green'));
    direct.sim.connect('uno.2', 'bar1.A1');
    direct.sim.connect('uno.GND.1', 'bar1.C1');
    direct.sim.circuit.build();
    direct.sim.runFor(ms(50));
    expect(direct.sim.circuit.getDiagnostics().some((d) => d.key.startsWith('bar1:1:'))).toBe(true);
  });
});

describe('examples', () => {
  async function load(dir: string) {
    const project = loadProjectDir(dir);
    const sim = buildSimulation(project);
    loadFirmware(sim, 'uno', await compileOrThrow(project.sketches.uno));
    return sim;
  }

  it('keypad-lock opens the servo on the right password and relocks', async () => {
    const sim = await load('examples/keypad-lock');
    const pad = sim.getPart<MembraneKeypad>('keypad1');
    const angle = () => Number(sim.getPart('servo1').getState().angle);
    const tap = (key: string) => {
      pad.handleInput('press', undefined, key);
      sim.runFor(ms(100));
      pad.handleInput('release', undefined, key);
      sim.runFor(ms(100));
    };
    sim.runFor(ms(1500)); // LiquidCrystal_I2C.init() waits ~1 s
    expect(angle()).toBeCloseTo(0, 0);
    for (const key of ['0,0', '0,1', '0,2', '1,0', '3,2']) tap(key); // 1 2 3 4 #
    sim.runFor(ms(400));
    expect(angle()).toBeCloseTo(90, 0);
    sim.runFor(seconds(3));
    expect(angle()).toBeCloseTo(0, 0);
    for (const key of ['0,0', '0,0', '0,0', '0,0', '3,2']) tap(key); // 1 1 1 1 #
    sim.runFor(ms(1000));
    expect(angle()).toBeCloseTo(0, 0);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });

  it('ir-remote-leds toggles LEDs from remote keys', async () => {
    const sim = await load('examples/ir-remote-leds');
    const remote = sim.getPart<IrRemote>('remote1');
    const lit = (id: string) => sim.getPart<Led>(id).current > 0.005;
    sim.runFor(ms(300));
    const tap = (command: number) => {
      remote.handleInput('press', command);
      sim.runFor(ms(90));
      remote.handleInput('release');
      sim.runFor(ms(200));
    };
    tap(0x30);
    tap(0x7a);
    expect([lit('led1'), lit('led2'), lit('led3')]).toEqual([true, false, true]);
    tap(0xa2);
    expect([lit('led1'), lit('led2'), lit('led3')]).toEqual([false, false, false]);
    expect(sim.circuit.getDiagnostics()).toEqual([]);
  });
});
