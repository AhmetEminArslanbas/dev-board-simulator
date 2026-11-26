import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Sx1276, loraAirtimeNs, loraSensitivityDbm } from '@sim/parts';
import { compileOrThrow } from './helpers';

interface Node {
  board: AvrBoard;
  chip: Sx1276;
  serial: () => string;
}

function wire(sim: Simulation, id: string, hex: string, extraDistance = 0): Node {
  const board = sim.addPart(new AvrBoard(id, ARDUINO_UNO));
  const chip = sim.addPart(new Sx1276(`lora-${id}`, extraDistance));
  const pins: [string, string][] = [
    ['10', 'NSS'],
    ['9', 'RST'],
    ['2', 'DIO0'],
    ['11', 'MOSI'],
    ['12', 'MISO'],
    ['13', 'SCK'],
    ['3.3V', '3.3V'],
    ['GND.1', 'GND'],
  ];
  chip.canvasPosition = { x: id === 'rx' ? 1000 : 0, y: 0 };
  for (const [boardPin, chipPin] of pins) sim.connect(`${id}.${boardPin}`, `${chip.id}.${chipPin}`);
  let text = '';
  board.onSerial((b) => (text += String.fromCharCode(b)));
  board.loadProgram(hex);
  return { board, chip, serial: () => text };
}

async function link(txCode: string, rxCode: string, txExtraDistance = 0) {
  const sim = new Simulation();
  const tx = wire(sim, 'tx', await compileOrThrow(txCode), txExtraDistance);
  const rx = wire(sim, 'rx', await compileOrThrow(rxCode));
  sim.circuit.build();
  return { sim, tx, rx };
}

const sender = (sf: number, sync = 0) => `
#include <SPI.h>
#include <LoRa.h>
void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);
  if (!LoRa.begin(433E6)) { Serial.println("LORA_FAIL"); while (1) {} }
  LoRa.setSpreadingFactor(${sf});
  ${sync ? `LoRa.setSyncWord(${sync});` : ''}
  Serial.println("LORA_OK");
}
int n = 0;
void loop() {
  unsigned long t = millis();
  LoRa.beginPacket();
  LoRa.print("hello ");
  LoRa.print(n++);
  LoRa.endPacket();
  Serial.print("TX_MS:");
  Serial.println(millis() - t);
  delay(300);
}
`;

const receiver = (sf: number, sync = 0) => `
#include <SPI.h>
#include <LoRa.h>
void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);
  if (!LoRa.begin(433E6)) { Serial.println("LORA_FAIL"); while (1) {} }
  LoRa.setSpreadingFactor(${sf});
  ${sync ? `LoRa.setSyncWord(${sync});` : ''}
}
void loop() {
  int size = LoRa.parsePacket();
  if (size) {
    Serial.print("RX:");
    while (LoRa.available()) Serial.print((char)LoRa.read());
    Serial.print(" RSSI:");
    Serial.println(LoRa.packetRssi());
  }
}
`;

const txMillis = (text: string): number[] => [...text.matchAll(/TX_MS:(\d+)/g)].map((m) => Number(m[1]));

describe('LoRa airtime and sensitivity', () => {
  it('matches the Semtech AN1200.13 examples', () => {
    const base = { bwHz: 125_000, cr: 1, preamble: 8, crc: true, implicitHeader: false, lowDataRateOptimize: false };
    expect(loraAirtimeNs({ ...base, sf: 7, payloadBytes: 10 }) / 1e6).toBeCloseTo(41.216, 2);
    expect(loraAirtimeNs({ ...base, sf: 12, payloadBytes: 10, lowDataRateOptimize: true }) / 1e6).toBeCloseTo(991.232, 2);
    expect(loraAirtimeNs({ ...base, sf: 7, payloadBytes: 10, implicitHeader: true })).toBeLessThan(loraAirtimeNs({ ...base, sf: 7, payloadBytes: 10 }));
  });

  it('sensitivity follows SF and BW', () => {
    expect(loraSensitivityDbm(7, 125_000)).toBe(-123);
    expect(loraSensitivityDbm(12, 125_000)).toBe(-137);
    expect(loraSensitivityDbm(7, 250_000)).toBeCloseTo(-120, 0);
  });
});

describe('SX1276 + LoRa library', () => {
  it('delivers a packet, reports RSSI and the SF7 time on air', async () => {
    const { sim, tx, rx } = await link(sender(7), receiver(7));
    sim.runFor(ms(1500));
    expect(tx.serial()).toContain('LORA_OK');
    expect(rx.serial()).toMatch(/RX:hello \d+ RSSI:-\d+/);
    const rssi = Number(/RSSI:(-\d+)/.exec(rx.serial())![1]);
    expect(rssi).toBeGreaterThan(-60);
    expect(rssi).toBeLessThan(-20);
    // "hello 0" = 7 bytes: 18 payload symbols + 12.25 preamble symbols at 1.024 ms
    const times = txMillis(tx.serial());
    expect(times[0]).toBeGreaterThanOrEqual(30);
    expect(times[0]).toBeLessThanOrEqual(34);
    expect(rx.chip.getState().received).toBeGreaterThan(0);
  }, 60_000);

  it('SF12 packets take much longer on the air', async () => {
    const { sim, tx, rx } = await link(sender(12), receiver(12));
    sim.runFor(ms(2000));
    const times = txMillis(tx.serial());
    expect(times[0]).toBeGreaterThan(780);
    expect(times[0]).toBeLessThan(880);
    expect(rx.serial()).toMatch(/RX:hello 0/);
  }, 60_000);

  it('does not hear a transmitter with another spreading factor', async () => {
    const other = await link(sender(7), receiver(9));
    other.sim.runFor(ms(1200));
    expect(other.tx.serial()).toContain('LORA_OK');
    expect(other.rx.serial()).not.toContain('RX:');
  }, 60_000);

  it('does not hear a transmitter with another sync word', async () => {
    const sync = await link(sender(7, 0xf3), receiver(7));
    sync.sim.runFor(ms(1200));
    expect(sync.rx.serial()).not.toContain('RX:');
  }, 60_000);

  it('at 100 km SF12 is still received', async () => {
    const far12 = await link(sender(12), receiver(12), 100_000);
    far12.sim.runFor(ms(2300));
    expect(far12.rx.serial()).toMatch(/RX:hello/);
  }, 60_000);

  it('at 100 km SF7 is too weak', async () => {
    const far7 = await link(sender(7), receiver(7), 100_000);
    far7.sim.runFor(ms(1500));
    expect(far7.rx.serial()).not.toContain('RX:');
    expect(far7.rx.chip.getState().lost).toBeGreaterThan(0);
  }, 60_000);
});

describe('SX1276 supply', () => {
  it('warns when the module is powered from 5 V', () => {
    const sim = new Simulation();
    const board = sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const chip = sim.addPart(new Sx1276('lora'));
    sim.connect('uno.5V', 'lora.3.3V');
    sim.connect('uno.GND.1', 'lora.GND');
    const messages: string[] = [];
    sim.circuit.diagnosticListener = (d) => messages.push(d.key);
    sim.circuit.build();
    sim.runFor(ms(5));
    expect(board).toBeDefined();
    expect(chip.powered).toBe(true);
    expect(messages).toContain('lora:overvoltage');
  });
});
