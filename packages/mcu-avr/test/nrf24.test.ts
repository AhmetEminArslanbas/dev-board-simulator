import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Nrf24l01 } from '@sim/parts';
import { compileOrThrow } from './helpers';

interface Node {
  board: AvrBoard;
  radio: Nrf24l01;
  serial: () => string;
}

function wire(sim: Simulation, id: string, hex: string, extraDistance = 0): Node {
  const board = sim.addPart(new AvrBoard(id, ARDUINO_UNO));
  const radio = sim.addPart(new Nrf24l01(`radio-${id}`, extraDistance));
  const pins: [string, string][] = [
    ['9', 'CE'],
    ['10', 'CSN'],
    ['11', 'MOSI'],
    ['12', 'MISO'],
    ['13', 'SCK'],
    ['3.3V', 'VCC'],
    ['GND.1', 'GND'],
  ];
  for (const [boardPin, radioPin] of pins) sim.connect(`${id}.${boardPin}`, `${radio.id}.${radioPin}`);
  let text = '';
  board.onSerial((b) => (text += String.fromCharCode(b)));
  board.loadProgram(hex);
  return { board, radio, serial: () => text };
}

async function link(txCode: string, rxCode: string, txExtraDistance = 0) {
  const sim = new Simulation();
  const tx = wire(sim, 'tx', await compileOrThrow(txCode), txExtraDistance);
  const rx = wire(sim, 'rx', await compileOrThrow(rxCode));
  sim.circuit.build();
  return { sim, tx, rx };
}

const RECEIVER = `
#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10);
const byte address[6] = "00001";
void setup() {
  Serial.begin(9600);
  if (!radio.begin()) { Serial.println("NO_CHIP"); while (1) {} }
  radio.openReadingPipe(0, address);
  radio.setPALevel(RF24_PA_LOW);
  radio.startListening();
}
void loop() {
  if (radio.available()) {
    char text[32] = "";
    radio.read(&text, sizeof(text));
    Serial.print("GOT:");
    Serial.println(text);
  }
}
`;

const senderSketch = (channel: number) => `
#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10);
const byte address[6] = "00001";
byte rawStatus() {
  digitalWrite(10, LOW);
  byte s = SPI.transfer(0xFF);
  digitalWrite(10, HIGH);
  return s;
}
void setup() {
  Serial.begin(9600);
  if (!radio.begin()) { Serial.println("NO_CHIP"); while (1) {} }
  radio.setChannel(${channel});
  radio.openWritingPipe(address);
  radio.setPALevel(RF24_PA_LOW);
  radio.stopListening();
  const char text[] = "Hello";
  bool ok = radio.write(&text, sizeof(text));
  Serial.println(ok ? "TX_OK" : "TX_FAIL");
  radio.startFastWrite(&text, sizeof(text), 0);
  delay(60);
  Serial.print("STATUS:");
  Serial.println(rawStatus(), HEX);
}
void loop() {}
`;

describe('nRF24L01 + RadioMedium', () => {
  it('delivers a packet with auto-ack (write() returns true, receiver reads the text)', async () => {
    const { sim, tx, rx } = await link(senderSketch(76), RECEIVER);
    sim.runFor(ms(400));
    expect(rx.serial()).toContain('GOT:Hello');
    expect(tx.serial()).toContain('TX_OK');
    const state = tx.radio.getState();
    expect(state.sent).toBeGreaterThanOrEqual(1);
    expect(rx.radio.getState().received).toBeGreaterThanOrEqual(1);
    expect(typeof state.lastRssiDbm).toBe('number');
  }, 60_000);

  it('fails with MAX_RT when the receiver listens on another channel', async () => {
    const rxOnOtherChannel = RECEIVER.replace('radio.startListening();', 'radio.setChannel(10);\n  radio.startListening();');
    const { sim, tx, rx } = await link(senderSketch(76), rxOnOtherChannel);
    sim.runFor(ms(600));
    expect(tx.serial()).toContain('TX_FAIL');
    expect(tx.serial()).toMatch(/STATUS:[1-9A-F][0-9A-F]?/);
    const status = parseInt(/STATUS:([0-9A-F]+)/.exec(tx.serial())![1], 16);
    expect(status & 0x10).toBe(0x10);
    expect(rx.serial()).not.toContain('GOT:');
    expect(tx.radio.getState().plosCount).toBeGreaterThanOrEqual(1);
    expect(rx.radio.getState().received).toBe(0);
  }, 60_000);

  it('loses packets when the extra distance exceeds the link budget', async () => {
    const { sim, tx, rx } = await link(senderSketch(76), RECEIVER, 1500);
    sim.runFor(ms(600));
    expect(tx.serial()).toContain('TX_FAIL');
    expect(rx.serial()).not.toContain('GOT:');
    expect(rx.radio.getState().lost).toBeGreaterThan(0);
    expect(rx.radio.getState().received).toBe(0);
  }, 60_000);

  it('can change the distance while running (extraDistance input)', async () => {
    const { sim, tx, rx } = await link(senderSketch(76), RECEIVER);
    tx.radio.handleInput('set', 5000, 'extraDistance');
    expect(tx.radio.getState().extraDistance).toBe(2000);
    tx.radio.handleInput('set', 3, 'extraDistance');
    sim.runFor(ms(400));
    expect(rx.serial()).toContain('GOT:Hello');
  }, 60_000);

  it('carries ACK payloads back to the transmitter (two-way data)', async () => {
    const rxCode = `
#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10);
const byte address[6] = "00001";
void setup() {
  Serial.begin(9600);
  radio.begin();
  radio.enableAckPayload();
  radio.openReadingPipe(1, address);
  radio.setPALevel(RF24_PA_LOW);
  radio.startListening();
  const char reply[] = "PONG";
  radio.writeAckPayload(1, &reply, sizeof(reply));
}
void loop() {
  if (radio.available()) {
    char text[32] = "";
    radio.read(&text, sizeof(text));
    Serial.print("GOT:");
    Serial.println(text);
  }
}
`;
    const txCode = `
#include <SPI.h>
#include <RF24.h>
RF24 radio(9, 10);
const byte address[6] = "00001";
void setup() {
  Serial.begin(9600);
  radio.begin();
  radio.enableAckPayload();
  radio.openWritingPipe(address);
  radio.setPALevel(RF24_PA_LOW);
  radio.stopListening();
  const char text[] = "PING";
  bool ok = radio.write(&text, sizeof(text));
  Serial.println(ok ? "TX_OK" : "TX_FAIL");
  if (ok && radio.isAckPayloadAvailable()) {
    char reply[32] = "";
    radio.read(&reply, sizeof(reply));
    Serial.print("ACK:");
    Serial.println(reply);
  }
}
void loop() {}
`;
    const { sim, tx, rx } = await link(txCode, rxCode);
    sim.runFor(ms(400));
    expect(rx.serial()).toContain('GOT:PING');
    expect(tx.serial()).toContain('TX_OK');
    expect(tx.serial()).toContain('ACK:PONG');
  }, 60_000);
});
