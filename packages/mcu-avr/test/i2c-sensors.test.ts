import { beforeAll, describe, expect, it } from 'vitest';
import { Part, Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Ads1115, Bme280, Ds3231, Hx711, Mpu6050, Potentiometer } from '@sim/parts';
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
  // BME/BMP280 are 3.3 V parts (abs. max 4.25 V)
  sim.connect(/^bm[ep]/.test(id) ? 'uno.3.3V' : 'uno.5V', `${id}.${vcc}`);
  sim.connect('uno.GND.1', `${id}.${gnd}`);
};

const i2c = (sim: Simulation, id: string) => {
  sim.connect('uno.A4', `${id}.SDA`);
  sim.connect('uno.A5', `${id}.SCL`);
};

const lines = (text: string) => text.trim().split(/\r?\n/);
/** Last line that was terminated (a running sketch may be in the middle of printing the next one). */
const lastLine = (text: string) => lines(text.slice(0, text.lastIndexOf('\n'))).pop() ?? '';
const numbers = (line: string) => line.split(/\s+/).slice(1).map(Number);
const find = (text: string, tag: string) => lines(text).find((l) => l.startsWith(`${tag} `)) ?? '';

const MPU_RAW = `
#include <Wire.h>
void wr(uint8_t r, uint8_t v) { Wire.beginTransmission(0x68); Wire.write(r); Wire.write(v); Wire.endTransmission(); }
uint8_t rd(uint8_t r) { Wire.beginTransmission(0x68); Wire.write(r); Wire.endTransmission(false); Wire.requestFrom(0x68, 1); return Wire.read(); }
void burst(const char* tag) {
  Wire.beginTransmission(0x68); Wire.write(0x3B); Wire.endTransmission(false);
  Wire.requestFrom(0x68, 14);
  Serial.print(tag);
  for (int i = 0; i < 7; i++) {
    int16_t hi = Wire.read();
    int16_t lo = Wire.read();
    Serial.print(' '); Serial.print((int16_t)((hi << 8) | lo));
  }
  Serial.println();
}
void setup() {
  Serial.begin(115200); Wire.begin(); pinMode(2, INPUT);
  Serial.print("WHO "); Serial.println(rd(0x75));
  Serial.print("PWR "); Serial.println(rd(0x6B));
  burst("SLEEP");
  wr(0x6B, 0x00);
  wr(0x1C, 0x18); wr(0x1B, 0x18); delay(5); burst("FS3");
  wr(0x1C, 0x00); wr(0x1B, 0x00); burst("FS0");
  wr(0x19, 7); wr(0x1A, 3); wr(0x37, 0x20); wr(0x38, 0x01); delay(30);
  Serial.print("INTPIN "); Serial.println(digitalRead(2));
  Serial.print("INTST "); Serial.println(rd(0x3A));
  Serial.print("INTPIN2 "); Serial.println(digitalRead(2));
  wr(0x6B, 0x40); burst("SLEEP2");
}
void loop() {}
`;

const MPU_LIGHT = `
#include <Wire.h>
#include <MPU6050_light.h>
MPU6050 mpu(Wire);
void setup() { Serial.begin(115200); Wire.begin(); Serial.print("BEGIN "); Serial.println(mpu.begin()); }
void loop() {
  mpu.update();
  Serial.print("D "); Serial.print(mpu.getAccX(), 2); Serial.print(' '); Serial.print(mpu.getAccY(), 2);
  Serial.print(' '); Serial.print(mpu.getAccZ(), 2); Serial.print(' '); Serial.print(mpu.getTemp(), 1);
  Serial.print(' '); Serial.println(mpu.getGyroX(), 1);
  delay(100);
}
`;

const BME_SKETCH = `
#include <Adafruit_BME280.h>
Adafruit_BME280 bme;
void setup() {
  Serial.begin(115200);
  if (!bme.begin(0x76)) { Serial.println("NOBME"); return; }
  bme.setSampling(Adafruit_BME280::MODE_SLEEP);
  delay(5);
  bme.setSampling(Adafruit_BME280::MODE_FORCED, Adafruit_BME280::SAMPLING_X16, Adafruit_BME280::SAMPLING_X16,
                  Adafruit_BME280::SAMPLING_X16, Adafruit_BME280::FILTER_OFF);
  unsigned long t0 = millis();
  bme.takeForcedMeasurement();
  Serial.print("FORCED_MS "); Serial.println(millis() - t0);
  bme.setSampling(Adafruit_BME280::MODE_NORMAL, Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::SAMPLING_X1,
                  Adafruit_BME280::SAMPLING_X1, Adafruit_BME280::FILTER_OFF, Adafruit_BME280::STANDBY_MS_0_5);
}
void loop() {
  Serial.print("V "); Serial.print(bme.readTemperature(), 2); Serial.print(' ');
  Serial.print(bme.readPressure() / 100.0, 2); Serial.print(' '); Serial.println(bme.readHumidity(), 2);
  delay(100);
}
`;

const BMP_SKETCH = `
#include <Adafruit_BMP280.h>
Adafruit_BMP280 bmp;
void setup() { Serial.begin(115200); Serial.print("BEGIN "); Serial.println(bmp.begin(0x76) ? 1 : 0); }
void loop() {
  Serial.print("V "); Serial.print(bmp.readTemperature(), 2); Serial.print(' ');
  Serial.println(bmp.readPressure() / 100.0, 2);
  delay(100);
}
`;

const RTC_SKETCH = `
#include <Wire.h>
#include <RTClib.h>
RTC_DS3231 rtc;
void show(const char* tag) {
  DateTime n = rtc.now();
  char b[48];
  sprintf(b, "%s %04d-%02d-%02d %02d:%02d:%02d", tag, n.year(), n.month(), n.day(), n.hour(), n.minute(), n.second());
  Serial.println(b);
}
void setup() {
  Serial.begin(115200);
  pinMode(2, INPUT_PULLUP);
  if (!rtc.begin()) { Serial.println("NORTC"); return; }
  Serial.print("LOST "); Serial.println(rtc.lostPower());
  show("T0");
  delay(3000);
  show("T3");
  rtc.adjust(DateTime(2030, 5, 17, 23, 59, 58));
  show("ADJ");
  delay(3000);
  show("ROLL");
  Serial.print("TEMP "); Serial.println(rtc.getTemperature(), 2);
  rtc.writeSqwPinMode(DS3231_OFF);
  rtc.setAlarm1(DateTime(2030, 5, 18, 0, 0, 6), DS3231_A1_Hour);
  Serial.print("PIN0 "); Serial.println(digitalRead(2));
  delay(6000);
  Serial.print("PIN1 "); Serial.println(digitalRead(2));
  Serial.print("FIRED "); Serial.println(rtc.alarmFired(1));
  rtc.clearAlarm(1);
  Serial.print("PIN2 "); Serial.println(digitalRead(2));
}
void loop() {}
`;

const ADS_SKETCH = `
#include <Adafruit_ADS1X15.h>
Adafruit_ADS1115 ads;
void setup() {
  Serial.begin(115200);
  Serial.print("BEGIN "); Serial.println(ads.begin() ? 1 : 0);
  pinMode(3, INPUT_PULLUP);
  ads.setGain(GAIN_ONE);
  Serial.print("A0 "); Serial.println(ads.readADC_SingleEnded(0));
  Serial.print("A0V "); Serial.println(ads.computeVolts(ads.readADC_SingleEnded(0)), 3);
  Serial.print("DIFF "); Serial.println(ads.readADC_Differential_0_1());
  ads.startComparator_SingleEnded(0, 16000);
  delay(60);
  Serial.print("ALERT_LOW "); Serial.println(digitalRead(3));
  ads.getLastConversionResults();
  ads.startComparator_SingleEnded(0, 24000);
  delay(60);
  Serial.print("ALERT_HIGH "); Serial.println(digitalRead(3));
}
void loop() {}
`;

const HX_SKETCH = `
#include <HX711.h>
HX711 scale;
void setup() {
  Serial.begin(115200);
  scale.begin(4, 5);
  scale.set_scale(420.0);
  scale.tare();
  Serial.println("TARED");
}
void loop() {
  Serial.print("W "); Serial.print(scale.read()); Serial.print(' '); Serial.println(scale.get_units(3), 1);
  delay(100);
}
`;

const hexes: Record<string, string> = {};
beforeAll(async () => {
  const sketches = { MPU_RAW, MPU_LIGHT, BME_SKETCH, BMP_SKETCH, RTC_SKETCH, ADS_SKETCH, HX_SKETCH };
  for (const [name, code] of Object.entries(sketches)) hexes[name] = await compileOrThrow(code);
}, 900_000);

describe('MPU6050', () => {
  it('follows the register map: WHO_AM_I, sleep, full-scale ranges, data-ready interrupt', () => {
    const imu = new Mpu6050('imu1', 0x68, 0.5, -0.25, 1, 100, -50, 10, 25);
    const { sim, serial } = setup(hexes.MPU_RAW, imu);
    power(sim, 'imu1');
    i2c(sim, 'imu1');
    sim.connect('uno.2', 'imu1.INT');
    sim.circuit.build();
    sim.runFor(ms(400));
    const out = serial();
    expect(find(out, 'WHO')).toBe('WHO 104');
    expect(find(out, 'PWR')).toBe('PWR 64');
    expect(numbers(find(out, 'SLEEP'))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // +-16 g (2048 LSB/g) and +-2000 deg/s (16.4 LSB/deg/s); temperature = (raw / 340) + 36.53
    expect(numbers(find(out, 'FS3'))).toEqual([1024, -512, 2048, -3920, 1640, -820, 164]);
    // +-2 g (16384 LSB/g) and +-250 deg/s (131 LSB/deg/s)
    expect(numbers(find(out, 'FS0'))).toEqual([8192, -4096, 16384, -3920, 13100, -6550, 1310]);
    expect(find(out, 'INTPIN')).toBe('INTPIN 1');
    expect(find(out, 'INTST')).toBe('INTST 1');
    expect(find(out, 'INTPIN2')).toBe('INTPIN2 0');
    expect(numbers(find(out, 'SLEEP2'))).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('imu1'))).toEqual([]);
  });

  it('works with the MPU6050_light library and live inputs', () => {
    const imu = new Mpu6050('imu1', 0x68, 0.5, -0.25, 0.8, 100, 0, 0, 30);
    const { sim, serial } = setup(hexes.MPU_LIGHT, imu);
    power(sim, 'imu1');
    i2c(sim, 'imu1');
    sim.circuit.build();
    sim.runFor(ms(600));
    expect(find(serial(), 'BEGIN')).toBe('BEGIN 0');
    let [ax, ay, az, t, gx] = numbers(lastLine(serial()));
    expect([ax, ay, az]).toEqual([0.5, -0.25, 0.8]);
    expect(Math.abs(t - 30)).toBeLessThan(0.3);
    expect(Math.abs(gx - 100)).toBeLessThan(0.5);

    imu.handleInput('set', -1, 'ax');
    imu.handleInput('set', 12, 'temperature');
    sim.runFor(ms(300));
    [ax, , , t] = numbers(lastLine(serial()));
    expect(ax).toBe(-1);
    expect(Math.abs(t - 12)).toBeLessThan(0.3);
  });

  it('AD0 high moves it to 0x69', () => {
    const imu = new Mpu6050('imu1');
    const { sim } = setup(hexes.MPU_LIGHT, imu);
    power(sim, 'imu1');
    sim.connect('uno.5V', 'imu1.AD0');
    sim.circuit.build();
    expect(imu.i2cAddress()).toBe(0x69);
  });
});

describe('BME280 / BMP280', () => {
  const wire = (part: Bme280) => {
    const r = setup(part.variant === 'bme280' ? hexes.BME_SKETCH : hexes.BMP_SKETCH, part);
    power(r.sim, part.id);
    i2c(r.sim, part.id);
    r.sim.circuit.build();
    return r;
  };

  it('BME280 with Adafruit_BME280: values, forced-mode conversion time, live changes', () => {
    const bme = new Bme280('bme1', 'bme280', 0x76, 21.7, 1003.4, 63);
    const { sim, serial } = wire(bme);
    sim.runFor(ms(1200));
    const forced = Number(find(serial(), 'FORCED_MS').split(' ')[1]);
    // 16x oversampling on T, P and H: 1 + 2*16 + (2*16 + 0.5) * 2 = 98 ms typical
    expect(forced).toBeGreaterThan(85);
    expect(forced).toBeLessThan(125);
    let [t, p, h] = numbers(lastLine(serial()));
    expect(Math.abs(t - 21.7)).toBeLessThan(0.1);
    expect(Math.abs(p - 1003.4)).toBeLessThan(1);
    expect(Math.abs(h - 63)).toBeLessThan(1);

    bme.handleInput('set', -12.3, 'temperature');
    bme.handleInput('set', 850, 'pressure');
    bme.handleInput('set', 8, 'humidity');
    sim.runFor(ms(400));
    [t, p, h] = numbers(lastLine(serial()));
    expect(Math.abs(t + 12.3)).toBeLessThan(0.1);
    expect(Math.abs(p - 850)).toBeLessThan(1);
    expect(Math.abs(h - 8)).toBeLessThan(1);
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('bme1'))).toEqual([]);
  });

  it('BMP280 with Adafruit_BMP280 (chip id 0x58)', () => {
    const bmp = new Bme280('bmp1', 'bmp280', 0x76, 33.3, 1020.5, 0);
    const { sim, serial } = wire(bmp);
    sim.runFor(ms(800));
    expect(find(serial(), 'BEGIN')).toBe('BEGIN 1');
    const [t, p] = numbers(lastLine(serial()));
    expect(Math.abs(t - 33.3)).toBeLessThan(0.1);
    expect(Math.abs(p - 1020.5)).toBeLessThan(1);
  });

  it('the BME280 library refuses a BMP280 (wrong chip id)', () => {
    const bmp = new Bme280('bmp1', 'bmp280');
    const { sim, serial } = setup(hexes.BME_SKETCH, bmp);
    power(sim, 'bmp1');
    i2c(sim, 'bmp1');
    sim.circuit.build();
    sim.runFor(ms(300));
    expect(serial()).toContain('NOBME');
  });
});

describe('DS3231', () => {
  const START = Date.UTC(2026, 10, 24, 12, 0, 0);

  it('keeps time with the sim clock, adjust() sets it, alarm 1 pulls SQW/INT low', () => {
    const rtc = new Ds3231('rtc1', START, 24.75);
    const { sim, serial } = setup(hexes.RTC_SKETCH, rtc);
    power(sim, 'rtc1');
    i2c(sim, 'rtc1');
    sim.connect('uno.2', 'rtc1.SQW');
    sim.circuit.build();
    sim.runFor(ms(17_000));
    const out = serial();
    expect(find(out, 'LOST')).toBe('LOST 0');
    expect(find(out, 'T0')).toBe('T0 2026-11-24 12:00:00');
    expect(find(out, 'T3')).toBe('T3 2026-11-24 12:00:03');
    expect(find(out, 'ADJ')).toMatch(/^ADJ 2030-05-17 23:59:58/);
    expect(find(out, 'ROLL')).toBe('ROLL 2030-05-18 00:00:01');
    expect(find(out, 'TEMP')).toBe('TEMP 24.75');
    expect(find(out, 'PIN0')).toBe('PIN0 1');
    expect(find(out, 'PIN1')).toBe('PIN1 0');
    expect(find(out, 'FIRED')).toBe('FIRED 1');
    expect(find(out, 'PIN2')).toBe('PIN2 1');
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('rtc1'))).toEqual([]);
  });

  it('reads and writes the 12-hour format and keeps BCD registers', () => {
    const rtc = new Ds3231('rtc1', Date.UTC(2031, 11, 31, 15, 4, 5));
    const { sim } = setup(hexes.RTC_SKETCH, rtc);
    power(sim, 'rtc1');
    i2c(sim, 'rtc1');
    sim.circuit.build();
    const read = (): number[] => {
      rtc.i2cStart(false);
      rtc.i2cWrite(0);
      rtc.i2cStart(true);
      const bytes = Array.from({ length: 7 }, () => rtc.i2cRead());
      rtc.i2cStop();
      return bytes;
    };
    expect(read().slice(0, 3)).toEqual([0x05, 0x04, 0x15]);
    rtc.i2cStart(false);
    rtc.i2cWrite(0x02);
    rtc.i2cWrite(0x40 | 0x20 | 0x03); // 12 h mode, 3 PM
    rtc.i2cStop();
    const bytes = read();
    expect(bytes[2]).toBe(0x63);
    expect(rtc.getState().time).toMatch(/ 15:04:/);
    expect(bytes.slice(4)).toEqual([0x31, 0x12, 0x31]);
  });
});

describe('ADS1115', () => {
  it('Adafruit_ADS1X15 reads a potentiometer, differential inputs and the ALRT comparator', () => {
    const { sim, serial } = setup(
      hexes.ADS_SKETCH,
      new Ads1115('adc1'),
      new Potentiometer('pot1', 10_000, 0.5),
      new Potentiometer('pot2', 10_000, 0.2),
    );
    power(sim, 'adc1', 'VDD');
    i2c(sim, 'adc1');
    power(sim, 'pot1');
    power(sim, 'pot2');
    sim.connect('pot1.SIG', 'adc1.A0');
    sim.connect('pot2.SIG', 'adc1.A1');
    sim.connect('uno.3', 'adc1.ALRT');
    sim.circuit.build();
    sim.runFor(ms(600));
    const out = serial();
    expect(find(out, 'BEGIN')).toBe('BEGIN 1');
    // 2.5 V at +-4.096 V full scale = 20000 counts
    expect(Math.abs(Number(find(out, 'A0').split(' ')[1]) - 20000)).toBeLessThan(40);
    expect(Math.abs(Number(find(out, 'A0V').split(' ')[1]) - 2.5)).toBeLessThan(0.01);
    // A0 - A1 = 2.5 V - 1 V = 1.5 V = 12000 counts
    expect(Math.abs(Number(find(out, 'DIFF').split(' ')[1]) - 12000)).toBeLessThan(40);
    expect(find(out, 'ALERT_LOW')).toBe('ALERT_LOW 0');
    expect(find(out, 'ALERT_HIGH')).toBe('ALERT_HIGH 1');
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('adc1'))).toEqual([]);
  });

  it('ADDR wired to VDD selects 0x49', () => {
    const adc = new Ads1115('adc1');
    const { sim } = setup(hexes.ADS_SKETCH, adc);
    power(sim, 'adc1', 'VDD');
    sim.connect('uno.5V', 'adc1.ADDR');
    sim.circuit.build();
    expect(adc.i2cAddress()).toBe(0x49);
  });
});

describe('HX711', () => {
  it('bogde HX711 library: raw read, tare and get_units follow the weight', () => {
    const hx = new Hx711('scale1', 0, 420);
    const { sim, serial } = setup(hexes.HX_SKETCH, hx);
    power(sim, 'scale1');
    sim.connect('uno.4', 'scale1.DT');
    sim.connect('uno.5', 'scale1.SCK');
    sim.circuit.build();
    sim.runFor(ms(3500));
    expect(serial()).toContain('TARED');
    let [raw, grams] = numbers(lastLine(serial()));
    expect(Math.abs(grams)).toBeLessThan(0.5);
    expect(raw).toBeGreaterThan(40_000);

    hx.handleInput('set', 250, 'weight');
    sim.runFor(ms(1200));
    [, grams] = numbers(lastLine(serial()));
    expect(Math.abs(grams - 250)).toBeLessThan(0.5);
    expect(hx.conversions).toBeGreaterThan(10);
    expect(sim.circuit.getDiagnostics().filter((d) => d.key.startsWith('scale1'))).toEqual([]);
  });
});

describe('modules without supply', () => {
  it('NACK and report which wire is missing', () => {
    const cases: [Part & { i2cStart(read: boolean): boolean }, string][] = [
      [new Mpu6050('imu1'), 'imu1'],
      [new Bme280('bme1'), 'bme1'],
      [new Ds3231('rtc1'), 'rtc1'],
      [new Ads1115('adc1'), 'adc1'],
    ];
    for (const [part, id] of cases) {
      const sim = new Simulation();
      sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
      sim.addPart(part);
      sim.circuit.build();
      expect(part.i2cStart(false)).toBe(false);
      expect(sim.circuit.getDiagnostics().some((d) => d.key === `${id}:unpowered`)).toBe(true);
    }
  });

  it('reports the supply in getState for the module power LED', () => {
    const vdd: Record<string, string> = { adc1: 'VDD' };
    for (const part of [new Bme280('bme1'), new Ds3231('rtc1'), new Ads1115('adc1')]) {
      const sim = new Simulation();
      sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
      sim.addPart(part);
      sim.circuit.build();
      expect(part.getState().powered).toBe(false);
      power(sim, part.id, vdd[part.id] ?? 'VCC');
      sim.circuit.build();
      expect(part.getState().powered).toBe(true);
    }
  });
});
