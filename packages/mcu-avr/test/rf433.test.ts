import { describe, expect, it } from 'vitest';
import { Simulation, ms } from '@sim/core';
import { ARDUINO_UNO, AvrBoard } from '@sim/mcu-avr';
import { Rf433Rx, Rf433Tx } from '@sim/parts';
import { compileOrThrow } from './helpers';

const TRANSMITTER = `
#include <RCSwitch.h>
RCSwitch sw = RCSwitch();
void setup() {
  Serial.begin(9600);
  sw.enableTransmit(10);
}
void loop() {
  sw.send(5393, 24);
  Serial.println("SENT");
  delay(500);
}
`;

const RECEIVER = `
#include <RCSwitch.h>
RCSwitch sw = RCSwitch();
void setup() {
  Serial.begin(9600);
  sw.enableReceive(0);
}
void loop() {
  if (sw.available()) {
    Serial.print("RX:");
    Serial.print(sw.getReceivedValue());
    Serial.print(" BITS:");
    Serial.println(sw.getReceivedBitlength());
    sw.resetAvailable();
  }
}
`;

async function link(distancePx: number, extraDistance = 0, power = true) {
  const sim = new Simulation();
  const txBoard = sim.addPart(new AvrBoard('tx', ARDUINO_UNO));
  const rxBoard = sim.addPart(new AvrBoard('rx', ARDUINO_UNO));
  const txRf = sim.addPart(new Rf433Tx('rftx', extraDistance));
  const rxRf = sim.addPart(new Rf433Rx('rfrx'));
  txRf.canvasPosition = { x: 0, y: 0 };
  rxRf.canvasPosition = { x: distancePx, y: 0 };
  sim.connect('tx.10', 'rftx.DATA');
  sim.connect('tx.5V', 'rftx.VCC');
  sim.connect('tx.GND.1', 'rftx.GND');
  sim.connect('rx.2', 'rfrx.DATA');
  if (power) sim.connect('rx.5V', 'rfrx.VCC');
  sim.connect('rx.GND.1', 'rfrx.GND');
  let tx = '';
  let rx = '';
  txBoard.onSerial((b) => (tx += String.fromCharCode(b)));
  rxBoard.onSerial((b) => (rx += String.fromCharCode(b)));
  txBoard.loadProgram(await compileOrThrow(TRANSMITTER));
  rxBoard.loadProgram(await compileOrThrow(RECEIVER));
  sim.circuit.build();
  return { sim, txRf, rxRf, tx: () => tx, rx: () => rx };
}

describe('433 MHz OOK link with RCSwitch', () => {
  it('receives the code sent with send(5393, 24)', async () => {
    const { sim, tx, rx } = await link(500);
    sim.runFor(ms(1500));
    expect(tx()).toContain('SENT');
    expect(rx()).toContain('RX:5393 BITS:24');
  }, 60_000);

  it('hears only noise when the transmitter is far out of range', async () => {
    const { sim, rxRf, rx } = await link(500, 600);
    sim.runFor(ms(1500));
    expect(rx()).not.toContain('RX:5393');
    expect(rxRf.getState().noise).toBe(true);
  }, 60_000);
});

describe('433 MHz receiver module', () => {
  it('outputs random noise pulses without a carrier', () => {
    const sim = new Simulation();
    sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const rx = sim.addPart(new Rf433Rx('rfrx'));
    sim.connect('uno.5V', 'rfrx.VCC');
    sim.connect('uno.GND.1', 'rfrx.GND');
    sim.circuit.build();
    let edges = 0;
    rx.data.onChange(() => edges++);
    sim.runFor(ms(100));
    expect(edges).toBeGreaterThan(50);
    expect(rx.getState().noise).toBe(true);
  });

  it('stays silent and warns when it has no supply', () => {
    const sim = new Simulation();
    sim.addPart(new AvrBoard('uno', ARDUINO_UNO));
    const rx = sim.addPart(new Rf433Rx('rfrx'));
    const keys: string[] = [];
    sim.circuit.diagnosticListener = (d) => keys.push(d.key);
    sim.circuit.build();
    sim.runFor(ms(50));
    expect(rx.getState().powered).toBe(false);
    expect(keys).toContain('rfrx:unpowered');
  });
});
