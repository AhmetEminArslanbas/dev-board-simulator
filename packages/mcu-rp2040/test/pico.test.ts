import { beforeAll, describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { PicoBoard } from '@sim/mcu-rp2040';
import { Max7219, Potentiometer, PushButton, Ssd1306 } from '@sim/parts';
import { compilePico } from './helpers';

/** Pico + serial capture; `serial()` returns everything the USB CDC `Serial` port printed so far. */
function boot(uf2: Uint8Array) {
  const sim = new Simulation();
  const pico = sim.addPart(new PicoBoard('pico'));
  let text = '';
  pico.onSerial((b) => (text += String.fromCharCode(b)));
  pico.loadProgram(uf2);
  return { sim, pico, serial: () => text };
}

const lastNumber = (text: string, key: string): number => {
  const all = [...text.matchAll(new RegExp(`${key}=(-?\\d+)`, 'g'))];
  return Number(all[all.length - 1]?.[1]);
};

const BLINK = `
void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
}
void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  Serial.println("on");
  delay(100);
  digitalWrite(LED_BUILTIN, LOW);
  Serial.println("off");
  delay(100);
}
`;

const BUTTON = `
void setup() {
  Serial.begin(115200);
  pinMode(14, INPUT_PULLUP);
}
void loop() {
  Serial.print("btn=");
  Serial.println(digitalRead(14));
  delay(50);
}
`;

const POT = `
void setup() { Serial.begin(115200); }
void loop() {
  Serial.print("adc=");
  Serial.println(analogRead(A0));
  delay(50);
}
`;

const OLED = `
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);
void setup() {
  Wire.begin();
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.drawPixel(10, 10, WHITE);
  display.setTextSize(1);
  display.setTextColor(WHITE);
  display.setCursor(0, 20);
  display.print("Hi");
  display.display();
}
void loop() {}
`;

const SPI_MAX = `
#include <SPI.h>
const int CS = 20;
void send(byte reg, byte val) {
  digitalWrite(CS, LOW);
  SPI.transfer(reg);
  SPI.transfer(val);
  digitalWrite(CS, HIGH);
}
void setup() {
  pinMode(CS, OUTPUT);
  digitalWrite(CS, HIGH);
  SPI.begin();
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0)); // the Pico core's default settings are LSB first
  send(0x0C, 1);
  send(0x0B, 7);
  send(0x0A, 5);
  send(0x09, 0);
  send(1, 0xA5);
  send(8, 0x81);
}
void loop() {}
`;

const UART_LOOPBACK = `
void setup() {
  Serial.begin(115200);
  Serial1.begin(9600);
}
void loop() {
  Serial1.print("Z");
  delay(20);
  while (Serial1.available()) {
    Serial.print("rx=");
    Serial.println((int)Serial1.read());
  }
  delay(30);
}
`;

const PWM = `
void setup() { analogWrite(15, 64); }
void loop() {}
`;

const images: Record<string, Uint8Array> = {};
beforeAll(async () => {
  const sources = { BLINK, BUTTON, POT, OLED, SPI_MAX, UART_LOOPBACK, PWM };
  for (const [name, code] of Object.entries(sources)) images[name] = await compilePico(code);
}, 1_800_000);

describe('Raspberry Pi Pico', () => {
  it('blinks GP25 and prints over USB serial', () => {
    const { sim, pico, serial } = boot(images.BLINK);
    const levels: boolean[] = [];
    pico.pin('GP25').onChange((p) => levels.push(p.isHigh(3.3)));
    sim.runFor(ms(1500));
    expect(levels.length).toBeGreaterThanOrEqual(6);
    expect(levels.slice(0, 4)).toEqual([true, false, true, false]);
    expect(serial()).toContain('on\r\n');
    expect(serial()).toContain('off\r\n');
    expect(pico.getState().running).toBe(true);
  });

  it('reads a push button on an INPUT_PULLUP pin', () => {
    const { sim, pico, serial } = boot(images.BUTTON);
    const btn = sim.addPart(new PushButton('btn', { bounce: false }));
    sim.connect('pico.GP14', 'btn.1.l');
    sim.connect('btn.2.r', 'pico.GND.1');
    sim.runFor(ms(400));
    expect(lastNumber(serial(), 'btn')).toBe(1);
    expect(pico.pin('GP14').voltage).toBeCloseTo(3.3, 1);
    btn.handleInput('press');
    sim.runFor(ms(300));
    expect(lastNumber(serial(), 'btn')).toBe(0);
    btn.handleInput('release');
    sim.runFor(ms(300));
    expect(lastNumber(serial(), 'btn')).toBe(1);
  });

  it('reads a potentiometer with analogRead(A0) (10-bit default on 3.3 V)', () => {
    const { sim, serial } = boot(images.POT);
    const pot = sim.addPart(new Potentiometer('pot', 10_000, 0.5));
    sim.connect('pico.3V3', 'pot.VCC');
    sim.connect('pico.GND.1', 'pot.GND');
    sim.connect('pico.GP26', 'pot.SIG');
    sim.runFor(ms(400));
    expect(Math.abs(lastNumber(serial(), 'adc') - 512)).toBeLessThanOrEqual(3);
    pot.handleInput('value', 0.25);
    sim.runFor(ms(300));
    expect(Math.abs(lastNumber(serial(), 'adc') - 256)).toBeLessThanOrEqual(3);
  });

  it('drives an SSD1306 OLED over I2C0 (GP4/GP5) with Wire', () => {
    const sim = new Simulation();
    const pico = sim.addPart(new PicoBoard('pico'));
    const oled = sim.addPart(new Ssd1306('oled1'));
    sim.connect('pico.GP4', 'oled1.DATA');
    sim.connect('pico.GP5', 'oled1.CLK');
    sim.connect('pico.GND.1', 'oled1.GND');
    sim.connect('pico.3V3', 'oled1.VIN');
    pico.loadProgram(images.OLED);
    sim.runFor(ms(1500));
    expect(oled.getState().on).toBe(true);
    expect(oled.pixel(10, 10)).toBe(true);
    expect(oled.pixel(11, 10)).toBe(false);
    let lit = 0;
    for (let y = 20; y < 28; y++) for (let x = 0; x < 12; x++) if (oled.pixel(x, y)) lit++;
    expect(lit).toBeGreaterThan(8);
  });

  it('drives a MAX7219 over SPI0 (GP18/GP19) with a GPIO chip select', () => {
    const sim = new Simulation();
    const pico = sim.addPart(new PicoBoard('pico'));
    const max = sim.addPart(new Max7219('max1', 1));
    sim.connect('pico.VBUS', 'max1.VCC');
    sim.connect('pico.GND.1', 'max1.GND');
    sim.connect('pico.GP19', 'max1.DIN');
    sim.connect('pico.GP18', 'max1.CLK');
    sim.connect('pico.GP20', 'max1.CS');
    pico.loadProgram(images.SPI_MAX);
    sim.runFor(ms(300));
    const rows = max.getState().rows as number[];
    expect(rows[0]).toBe(0xa5);
    expect(rows[7]).toBe(0x81);
    expect(max.getState().intensity).toEqual([5]);
  });

  it('echoes Serial1 (UART0 on GP0/GP1) through a wire loopback', () => {
    const { sim, serial } = boot(images.UART_LOOPBACK);
    sim.connect('pico.GP0', 'pico.GP1');
    sim.runFor(ms(600));
    expect(serial()).toContain(`rx=${'Z'.charCodeAt(0)}`);
  });

  it('produces PWM with the requested duty on analogWrite', () => {
    const { sim, pico } = boot(images.PWM);
    const edges: [number, boolean][] = [];
    pico.pin('GP15').onChange((p) => edges.push([sim.now, p.isHigh(3.3)]));
    sim.runFor(ms(100));
    let high = 0;
    let total = 0;
    for (let i = 1; i < edges.length - 1; i++) {
      const dt = edges[i + 1][0] - edges[i][0];
      total += dt;
      if (edges[i][1]) high += dt;
    }
    expect(total).toBeGreaterThan(ms(50));
    expect(high / total).toBeGreaterThan(0.22);
    expect(high / total).toBeLessThan(0.28);
  });

  it('warns when a 5 V output is wired to a GPIO', () => {
    const sim = new Simulation();
    sim.addPart(new PicoBoard('pico'));
    sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    sim.connect('uno.5V', 'pico.GP2');
    sim.connect('uno.GND.1', 'pico.GND.1');
    sim.circuit.build();
    sim.runFor(ms(1));
    const warning = sim.circuit.getDiagnostics().find((d) => d.key === 'pico:GP2:overvoltage');
    expect(warning?.level).toBe('error');
    expect(warning?.hint).toMatch(/seviye dönüştürücü/);
  });

  it('does not warn for a 3.3 V device on a GPIO', () => {
    const sim = new Simulation();
    sim.addPart(new PicoBoard('pico'));
    sim.connect('pico.3V3', 'pico.GP2');
    sim.circuit.build();
    sim.runFor(ms(1));
    expect(sim.circuit.getDiagnostics().some((d) => d.key.endsWith('overvoltage'))).toBe(false);
  });
});
