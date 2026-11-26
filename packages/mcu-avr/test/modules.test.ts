import { describe, expect, it } from 'vitest';
import { Part, Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Buzzer, Dht22, HcSr04, Led, PirSensor, RelayModule, Resistor, Servo, SevenSegment } from '@sim/parts';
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

describe('actuator modules', () => {
  it('servo follows Servo.write() at a finite speed', async () => {
    const hex = await compileOrThrow(`
#include <Servo.h>
Servo s;
void setup() { s.attach(9); s.write(0); delay(500); s.write(180); }
void loop() {}`);
    const servo = new Servo('sv');
    const { sim } = setup(hex, servo);
    power(sim, 'sv', 'V+');
    sim.connect('uno.9', 'sv.PWM');
    sim.circuit.build();
    sim.runFor(ms(450));
    expect(servo.angle).toBeCloseTo(0, 0);
    sim.runFor(ms(200)); // ~0.15 s into a 0.3 s sweep
    expect(servo.angle).toBeGreaterThan(20);
    expect(servo.angle).toBeLessThan(170);
    sim.runFor(ms(400));
    expect(servo.angle).toBeCloseTo(180, 0);
    expect(servo.pulseWidth / 1000).toBeGreaterThan(2350);
  });

  it('buzzer reports the tone() frequency and goes silent after noTone()', async () => {
    const hex = await compileOrThrow(`
void setup() { tone(8, 440); delay(200); noTone(8); }
void loop() {}`);
    const bz = new Buzzer('bz');
    const { sim } = setup(hex, bz);
    // Wired 'backwards' on purpose: piezos are not polarised.
    sim.connect('uno.8', 'bz.2');
    sim.connect('uno.GND.1', 'bz.1');
    sim.circuit.build();
    sim.runFor(ms(100));
    expect(bz.getState().frequency).toBeGreaterThan(435);
    expect(bz.getState().frequency).toBeLessThan(445);
    sim.runFor(ms(200));
    expect(bz.getState().frequency).toBe(0);
  });

  it('relay switches a LED on its NO contact after the operate time', async () => {
    const hex = await compileOrThrow(`
void setup() { pinMode(7, OUTPUT); delay(50); digitalWrite(7, HIGH); }
void loop() {}`);
    const relay = new RelayModule('rl');
    const led = new Led('led', 'green');
    const { sim } = setup(hex, relay, led, new Resistor('r', 220));
    power(sim, 'rl');
    sim.connect('uno.7', 'rl.IN');
    sim.connect('uno.5V', 'rl.COM');
    sim.connect('rl.NO', 'r.1');
    sim.connect('r.2', 'led.A');
    sim.connect('led.C', 'uno.GND.2');
    sim.circuit.build();
    sim.runFor(ms(55));
    expect(relay.on).toBe(false);
    expect(led.current).toBe(0);
    sim.runFor(ms(20));
    expect(relay.on).toBe(true);
    expect(led.current * 1000).toBeGreaterThan(10);
  });

  it('relay module reports its supply for the power LED', () => {
    const relay = new RelayModule('rl');
    const sim = new Simulation();
    sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    sim.addPart(relay);
    sim.circuit.build();
    expect(relay.getState().powered).toBe(false);
    power(sim, 'rl');
    sim.circuit.build();
    expect(relay.getState().powered).toBe(true);
  });

  it('7-segment shows the pattern for "1" and multiplexed 4-digit segments', async () => {
    const hex = await compileOrThrow(`
const byte pins[] = {2, 3, 4, 5, 6, 7, 8, 9}; // A..G, DP
void setup() {
  for (byte p : pins) pinMode(p, OUTPUT);
  digitalWrite(3, HIGH); digitalWrite(4, HIGH);
}
void loop() {}`);
    const seg = new SevenSegment('ss', 1, 'cathode');
    const { sim } = setup(hex, seg);
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'].forEach((s, i) => sim.connect(`uno.${i + 2}`, `ss.${s}`));
    sim.connect('uno.GND.1', 'ss.COM.1');
    sim.circuit.build();
    sim.runFor(ms(20));
    seg.getState();
    sim.runFor(ms(20));
    expect(seg.getState().segments).toEqual([0, 1, 1, 0, 0, 0, 0, 0]);
  });
});

describe('sensor modules', () => {
  it('HC-SR04 echo time gives the configured distance via pulseIn()', async () => {
    const hex = await compileOrThrow(`
void setup() { Serial.begin(115200); pinMode(9, OUTPUT); pinMode(10, INPUT); }
void loop() {
  digitalWrite(9, LOW); delayMicroseconds(2);
  digitalWrite(9, HIGH); delayMicroseconds(10); digitalWrite(9, LOW);
  unsigned long t = pulseIn(10, HIGH, 30000);
  Serial.println(t * 0.0343 / 2);
  delay(60);
}`);
    const sonar = new HcSr04('us', 50);
    const { sim, serial } = setup(hex, sonar);
    power(sim, 'us');
    sim.connect('uno.9', 'us.TRIG');
    sim.connect('uno.10', 'us.ECHO');
    sim.circuit.build();
    sim.runFor(ms(100));
    sonar.handleInput('set', 123, 'distance');
    sim.runFor(ms(200));
    const values = serial().trim().split(/\r?\n/).map(Number);
    // pulseIn() counts loop iterations, so it is ~0.5 % off on real hardware too.
    expect(Math.abs(values[0] - 50)).toBeLessThan(1);
    expect(Math.abs(values[values.length - 1] - 123)).toBeLessThan(1.5);
  });

  it('PIR output is high for the hold time after motion', async () => {
    const hex = await compileOrThrow(`
void setup() { pinMode(2, INPUT); pinMode(13, OUTPUT); }
void loop() { digitalWrite(13, digitalRead(2)); }`);
    const pir = new PirSensor('pir', 1);
    const led = new Led('led');
    const { sim } = setup(hex, pir, led, new Resistor('r', 220));
    power(sim, 'pir');
    sim.connect('uno.2', 'pir.OUT');
    sim.connect('uno.13', 'r.1');
    sim.connect('r.2', 'led.A');
    sim.connect('led.C', 'uno.GND.2');
    sim.circuit.build();
    sim.runFor(ms(10));
    expect(led.current).toBe(0);
    pir.handleInput('press');
    sim.runFor(ms(500));
    expect(led.current).toBeGreaterThan(0.005);
    sim.runFor(ms(600));
    expect(led.current).toBe(0);
  });

  it('DHT22 answers the Adafruit DHT library with temperature and humidity', async () => {
    const hex = await compileOrThrow(`
#include <DHT.h>
DHT dht(2, DHT22);
void setup() { Serial.begin(115200); dht.begin(); }
void loop() {
  delay(2100);
  Serial.print(dht.readTemperature(), 1); Serial.print(' '); Serial.println(dht.readHumidity(), 1);
}`);
    const dht = new Dht22('dht', -12.3, 65.5);
    const { sim, serial } = setup(hex, dht);
    power(sim, 'dht');
    sim.connect('uno.2', 'dht.SDA');
    sim.circuit.build();
    sim.runFor(ms(2300));
    expect(serial().trim()).toBe('-12.3 65.5');
    expect(dht.readings).toBe(1);
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('dht'))).toEqual([]);
  });
});
