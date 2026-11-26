import { describe, expect, it } from 'vitest';
import { Part, Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { BtPhone, Hc05, Hc05Options, Hc06 } from '@sim/parts';
import { compileOrThrow } from './helpers';

function addBoard(sim: Simulation, id: string, hex: string) {
  const board = sim.addPart(new AvrBoard(id, ARDUINO_UNO));
  let text = '';
  board.onSerial((b) => (text += String.fromCharCode(b)));
  board.loadProgram(hex);
  return { board, serial: () => text };
}

/** Module on the hardware UART: board TX (1) -> RXD, TXD -> board RX (0). */
function wireHardwareUart(sim: Simulation, boardId: string, module: Part): void {
  sim.connect(`${boardId}.1`, `${module.id}.RXD`);
  sim.connect(`${boardId}.0`, `${module.id}.TXD`);
  sim.connect(`${boardId}.5V`, `${module.id}.VCC`);
  sim.connect(`${boardId}.GND.1`, `${module.id}.GND`);
}

/** Module on SoftwareSerial pins: module TXD -> board 10 (RX), board 11 (TX) -> module RXD. */
function wireSoftUart(sim: Simulation, boardId: string, module: Part): void {
  sim.connect(`${boardId}.11`, `${module.id}.RXD`);
  sim.connect(`${boardId}.10`, `${module.id}.TXD`);
  sim.connect(`${boardId}.5V`, `${module.id}.VCC`);
  sim.connect(`${boardId}.GND.1`, `${module.id}.GND`);
}

const LED_SKETCH = `
String line;
void setup() {
  Serial.begin(9600);
  pinMode(13, OUTPUT);
}
void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\\n') {
      line.trim();
      if (line == "ON") digitalWrite(13, HIGH);
      else if (line == "OFF") digitalWrite(13, LOW);
      Serial.print("ACK:");
      Serial.println(line);
      line = "";
    } else line += c;
  }
}
`;

describe('HC-06 + virtual phone', () => {
  it('phone connects, switches the LED with ON/OFF and reads the reply', async () => {
    const sim = new Simulation();
    const uno = addBoard(sim, 'uno', await compileOrThrow(LED_SKETCH));
    const hc = sim.addPart(new Hc06('bt'));
    const phone = sim.addPart(new BtPhone('phone'));
    hc.canvasPosition = { x: 0, y: 0 };
    phone.canvasPosition = { x: 200, y: 0 };
    wireHardwareUart(sim, 'uno', hc);
    sim.circuit.build();
    sim.runFor(ms(1200));
    expect(phone.getState().connected).toBe(true);
    expect(hc.getState().connected).toBe(true);
    expect(hc.getState().led).toBe('on');

    phone.handleInput('text', undefined, 'send', 'ON');
    sim.runFor(ms(300));
    expect(sim.resolvePin('uno.13').voltage).toBeGreaterThan(4);
    expect(phone.getState().lines).toContain('ACK:ON');
    expect(uno.serial()).toContain('ACK:ON');

    phone.handleInput('text', undefined, 'send', 'OFF');
    sim.runFor(ms(300));
    expect(sim.resolvePin('uno.13').voltage).toBeLessThan(1);
    expect(phone.getState().lines).toContain('ACK:OFF');
  }, 60_000);

  it('keeps only the last 10 received lines', async () => {
    const sim = new Simulation();
    addBoard(sim, 'uno', await compileOrThrow(LED_SKETCH));
    const hc = sim.addPart(new Hc06('bt'));
    const phone = sim.addPart(new BtPhone('phone'));
    wireHardwareUart(sim, 'uno', hc);
    sim.circuit.build();
    sim.runFor(ms(1200));
    for (let i = 0; i < 12; i++) {
      phone.handleInput('text', undefined, 'send', `M${i}`);
      sim.runFor(ms(60));
    }
    sim.runFor(ms(200));
    const lines = phone.getState().lines as string[];
    expect(lines).toHaveLength(10);
    expect(lines[9]).toBe('ACK:M11');
  }, 60_000);

  it('does not connect when the PIN differs or the phone is too far away', async () => {
    const hex = await compileOrThrow(LED_SKETCH);
    const wrongPin = new Simulation();
    addBoard(wrongPin, 'uno', hex);
    const hc1 = wrongPin.addPart(new Hc06('bt', { pin: '0000' }));
    const phone1 = wrongPin.addPart(new BtPhone('phone'));
    wireHardwareUart(wrongPin, 'uno', hc1);
    wrongPin.circuit.build();
    wrongPin.runFor(ms(1500));
    expect(phone1.getState().connected).toBe(false);
    expect(hc1.getState().led).toBe('fast');

    const far = new Simulation();
    addBoard(far, 'uno', hex);
    const hc2 = far.addPart(new Hc06('bt'));
    const phone2 = far.addPart(new BtPhone('phone', { extraDistance: 40 }));
    wireHardwareUart(far, 'uno', hc2);
    far.circuit.build();
    far.runFor(ms(1500));
    expect(phone2.getState().connected).toBe(false);
    phone2.handleInput('set', 0, 'extraDistance');
    far.runFor(ms(1200));
    expect(phone2.getState().connected).toBe(true);
  }, 60_000);

  it('answers HC-06 style AT commands (no line ending) while not connected', async () => {
    const sim = new Simulation();
    const uno = addBoard(
      sim,
      'uno',
      await compileOrThrow(`
String reply;
void ask(const char* cmd) {
  Serial.print(cmd);
  delay(300);
  while (Serial.available()) reply += (char)Serial.read();
}
void setup() {
  Serial.begin(9600);
  delay(100);
  ask("AT");
  ask("AT+NAMEdrone");
  ask("AT+PIN4321");
  ask("AT+VERSION");
  ask("AT+BAUD4");
  Serial.println();
  Serial.print("REPLY:");
  Serial.println(reply);
}
void loop() {}
`),
    );
    const hc = sim.addPart(new Hc06('bt'));
    wireHardwareUart(sim, 'uno', hc);
    sim.circuit.build();
    sim.runFor(ms(2200));
    expect(uno.serial()).toContain('REPLY:OKOKsetnameOKsetPINOKlinvorV1.8OK9600');
    expect(hc.getState().name).toBe('drone');
    expect(hc.getState().pin).toBe('4321');
    expect(hc.getState().baud).toBe(9600);
  }, 60_000);
});

describe('HC-05 AT mode', () => {
  it('EN high at power-up gives 38400 baud AT mode with real reply formats', async () => {
    const sim = new Simulation();
    const uno = addBoard(
      sim,
      'uno',
      await compileOrThrow(`
#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void ask(const char* cmd) {
  bt.println(cmd);
  delay(120);
  Serial.print("[");
  Serial.print(cmd);
  Serial.print("] ");
  while (bt.available()) {
    char c = bt.read();
    if (c == '\\r') continue;
    Serial.print(c == '\\n' ? '|' : c);
  }
  Serial.println();
}
void setup() {
  Serial.begin(9600);
  bt.begin(38400);
  delay(100);
  ask("AT");
  ask("AT+VERSION?");
  ask("AT+NAME?");
  ask("AT+NAME=Drone");
  ask("AT+NAME?");
  ask("AT+ROLE=1");
  ask("AT+ROLE?");
  ask("AT+PSWD?");
  ask("AT+UART?");
  ask("AT+UART=57600,0,0");
  ask("AT+UART?");
  ask("AT+CMODE=1");
  ask("AT+BIND=98d3,31,fd1234");
  ask("AT+BIND?");
  ask("AT+ADDR?");
  ask("AT+STATE?");
  ask("AT+FOO");
}
void loop() {}
`),
    );
    const hc = sim.addPart(new Hc05('bt'));
    wireSoftUart(sim, 'uno', hc);
    sim.connect('uno.5V', 'bt.EN');
    sim.circuit.build();
    sim.runFor(ms(3000));
    const out = uno.serial();
    expect(out).toContain('[AT] OK|');
    expect(out).toContain('[AT+VERSION?] +VERSION:2.0-20100601|OK|');
    expect(out).toContain('[AT+NAME?] +NAME:HC-05|OK|');
    expect(out).toContain('[AT+NAME=Drone] OK|');
    expect(out).toContain('[AT+NAME?] +NAME:Drone|OK|');
    expect(out).toContain('[AT+ROLE?] +ROLE:1|OK|');
    expect(out).toContain('[AT+PSWD?] +PSWD:1234|OK|');
    expect(out).toContain('[AT+UART?] +UART:9600,0,0|OK|');
    expect(out).toContain('[AT+UART?] +UART:57600,0,0|OK|');
    expect(out).toContain('[AT+BIND?] +BIND:98d3:31:fd1234|OK|');
    expect(out).toMatch(/\[AT\+ADDR\?\] \+ADDR:98d3:31:[0-9a-f]{6}\|OK\|/);
    expect(out).toContain('[AT+STATE?] +STATE:INITIALIZED|OK|');
    expect(out).toContain('[AT+FOO] ERROR:(0)|');
    expect(hc.getState().mode).toBe('at');
    expect(hc.getState().led).toBe('slow');
  }, 60_000);
});

describe('HC-05 master and slave', () => {
  const MASTER = `
void setup() { Serial.begin(9600); }
void loop() { Serial.println("hello slave"); delay(200); }
`;
  const SLAVE = `
#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void setup() { Serial.begin(9600); bt.begin(9600); }
void loop() { while (bt.available()) Serial.write(bt.read()); }
`;

  async function pair(master: Hc05Options, slave: Hc05Options, distancePx = 300) {
    const sim = new Simulation();
    const m = addBoard(sim, 'm', await compileOrThrow(MASTER));
    const s = addBoard(sim, 's', await compileOrThrow(SLAVE));
    const hcM = sim.addPart(new Hc05('btm', { role: 1, cmode: 1, ...master }));
    const hcS = sim.addPart(new Hc05('bts', slave));
    hcM.canvasPosition = { x: 0, y: 0 };
    hcS.canvasPosition = { x: distancePx, y: 0 };
    wireHardwareUart(sim, 'm', hcM);
    wireSoftUart(sim, 's', hcS);
    sim.circuit.build();
    return { sim, m, s, hcM, hcS };
  }

  it('master with CMODE=1 finds the slave with the same PIN and streams data to it', async () => {
    const { sim, s, hcM, hcS } = await pair({}, {});
    sim.runFor(ms(500));
    expect(hcM.getState().connected).toBe(false);
    expect(hcM.getState().led).toBe('fast');
    expect(hcM.getState().statePin).toBe(false);
    sim.runFor(ms(2000));
    expect(hcM.getState().connected).toBe(true);
    expect(hcS.getState().connected).toBe(true);
    expect(hcM.getState().statePin).toBe(true);
    expect(hcM.getState().led).toBe('double');
    expect(s.serial()).toContain('hello slave');
  }, 60_000);

  it('CMODE=0 connects to the bound address only', async () => {
    const bound = await pair({ cmode: 0, bind: new Hc05('bts').btAddress }, {});
    bound.sim.runFor(ms(2300));
    expect(bound.hcM.getState().connected).toBe(true);
    expect(bound.s.serial()).toContain('hello slave');
  }, 60_000);

  it('CMODE=0 with another bound address finds nobody', async () => {
    const other = await pair({ cmode: 0, bind: '98d331000001' }, {});
    other.sim.runFor(ms(2300));
    expect(other.hcM.getState().connected).toBe(false);
  }, 60_000);

  it('a different PIN prevents the link', async () => {
    const wrongPin = await pair({ pin: '9999' }, {});
    wrongPin.sim.runFor(ms(2300));
    expect(wrongPin.hcM.getState().connected).toBe(false);
  }, 60_000);

  it('a slave 50 m away is out of range', async () => {
    const far = await pair({}, {}, 5000);
    far.sim.runFor(ms(2300));
    expect(far.hcM.getState().connected).toBe(false);
  }, 60_000);
});
