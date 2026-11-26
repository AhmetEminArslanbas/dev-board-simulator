import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NS_PER_MS, Part, Simulation } from '@sim/core';
import { BleHost, BlePhone, BlePhoneOptions, normalizeBleUuid } from '@sim/parts';
import { Esp32Ble } from '../src/ble';
import { ESP32C3_DEVKIT } from '../src/boards';
import { Esp32Board } from '../src/esp32-board';
import * as mailbox from '../src/mailbox';
import {
  MBOX_OP_BLE_ADV,
  MBOX_OP_BLE_DISCONNECT,
  MBOX_OP_BLE_GATT_CHAR,
  MBOX_OP_BLE_GATT_CLEAR,
  MBOX_OP_BLE_GATT_SERVICE,
  MBOX_OP_BLE_INIT,
  MBOX_OP_BLE_MTU,
  MBOX_OP_BLE_NOTIFY,
  MBOX_OP_BLE_POLL,
  MBOX_OP_BLE_VALUE,
  PENDING_BLE,
  WifiWarning,
  boardMac,
} from '../src/mailbox';

const NUS = '6E400001-B5A3-F393-E0A9-E50E24DCCA9E';
const NUS_RX = '6E400002-B5A3-F393-E0A9-E50E24DCCA9E';
const NUS_TX = '6E400003-B5A3-F393-E0A9-E50E24DCCA9E';
const RX_ID = 1;
const TX_ID = 2;
const PROP_READ = 1;
const PROP_WRITE = 2;
const PROP_NOTIFY = 4;

class FakeBoard extends Part implements BleHost {
  bleDevice!: Esp32Ble;
  constructor(id: string) {
    super(id, 'fake-esp32');
  }
}

const bytes = (text: string): number[] => [...new TextEncoder().encode(text)];
const uuidBytes = (uuid: string): number[] => (normalizeBleUuid(uuid).replace(/-/g, '').match(/../g) ?? []).map((pair) => parseInt(pair, 16));

interface CharSpec {
  id: number;
  uuid: string;
  props: number;
  value?: string;
  /** Descriptor uuids (value 0x0000). */
  descriptors?: string[];
}

function setup(options: { phone?: BlePhoneOptions; phoneX?: number } = {}) {
  const sim = new Simulation();
  const notified: number[] = [];
  const warnings: WifiWarning[] = [];
  const board = new FakeBoard('esp');
  board.bleDevice = new Esp32Ble(board, boardMac('esp'), (b) => notified.push(b), (w) => warnings.push(w));
  sim.addPart(board);
  board.bleDevice.attach(sim);
  const phone = new BlePhone('phone', options.phone);
  phone.canvasPosition = { x: options.phoneX ?? 300, y: 0 };
  sim.addPart(phone);
  return { sim, ble: board.bleDevice, phone, notified, warnings };
}

function upload(ble: Esp32Ble, services: { uuid: string; chars: CharSpec[] }[]): void {
  ble.handle(MBOX_OP_BLE_GATT_CLEAR, new Uint8Array());
  for (const service of services) {
    ble.handle(MBOX_OP_BLE_GATT_SERVICE, new Uint8Array(uuidBytes(service.uuid)));
    for (const c of service.chars) {
      const value = bytes(c.value ?? '');
      const descriptors = (c.descriptors ?? []).flatMap((d) => [...uuidBytes(d), 2, 0, 0]);
      const tx = [c.id & 0xff, c.id >> 8, ...uuidBytes(c.uuid), c.props, value.length & 0xff, value.length >> 8, ...value, (c.descriptors ?? []).length, ...descriptors];
      expect(ble.handle(MBOX_OP_BLE_GATT_CHAR, new Uint8Array(tx)).status).toBe(0);
    }
  }
}

const NUS_SERVICE = {
  uuid: NUS,
  chars: [
    { id: RX_ID, uuid: NUS_RX, props: PROP_WRITE },
    { id: TX_ID, uuid: NUS_TX, props: PROP_NOTIFY, descriptors: ['2902'] },
  ],
};

function startAdvertising(ble: Esp32Ble, services = [NUS_SERVICE], name = 'ESP32-Sim-BLE'): void {
  expect(ble.handle(MBOX_OP_BLE_INIT, new Uint8Array([1, ...bytes(name)])).status).toBe(0);
  upload(ble, services);
  expect(ble.handle(MBOX_OP_BLE_ADV, new Uint8Array([1, 1, ...uuidBytes(NUS)])).status).toBe(0);
}

const setValue = (ble: Esp32Ble, id: number, data: number[]) => ble.handle(MBOX_OP_BLE_VALUE, new Uint8Array([id & 0xff, id >> 8, ...data]));
const notify = (ble: Esp32Ble, id: number, indicate = 0) => ble.handle(MBOX_OP_BLE_NOTIFY, new Uint8Array([id & 0xff, id >> 8, indicate]));

function drain(ble: Esp32Ble): Uint8Array[] {
  const events: Uint8Array[] = [];
  for (let r = ble.handle(MBOX_OP_BLE_POLL, new Uint8Array()); r.status === 1; r = ble.handle(MBOX_OP_BLE_POLL, new Uint8Array())) events.push(r.rx!);
  return events;
}

const run = (sim: Simulation, milliseconds: number) => sim.runFor(milliseconds * NS_PER_MS);
const keys = (sim: Simulation) => sim.circuit.getDiagnostics().map((d) => d.key);
const lines = (phone: BlePhone) => phone.getState().lines as string[];

describe('ESP32 BLE peripheral and virtual phone', () => {
  it('keeps the operation codes in sync with sim_mbox.h', () => {
    const header = readFileSync(new URL('../firmware/libraries/SimSupport/src/sim_mbox.h', import.meta.url), 'utf8');
    const exported = mailbox as unknown as Record<string, number>;
    const ops = [...header.matchAll(/SIM_OP_(BLE_\w+)\s*=\s*(0x[0-9a-fA-F]+)/g)];
    expect(ops).toHaveLength(10);
    for (const [, name, value] of ops) expect(exported[`MBOX_OP_${name}`]).toBe(parseInt(value, 16));
    expect(header).toContain(`SIM_PENDING_BLE    (1u << 3)`);
    expect(PENDING_BLE).toBe(1 << 3);
  });

  it('connects to the advertising board, stops advertising and reports the link', () => {
    const { sim, ble, phone, notified } = setup();
    expect(ble.isAdvertising).toBe(false);
    startAdvertising(ble);
    expect(ble.isAdvertising).toBe(true);
    run(sim, 1500);

    expect(phone.getState().connected).toBe(true);
    expect(phone.getState().peer).toBe('esp.ble');
    expect(phone.getState().deviceName).toBe('ESP32-Sim-BLE');
    expect(ble.connected).toBe(true);
    expect(ble.isAdvertising).toBe(false);
    expect(notified).toContain(PENDING_BLE);
    const connected = drain(ble)[0];
    expect(connected[0]).toBe(1);
    expect(connected[7] | (connected[8] << 8)).toBe(23);
  });

  it('only connects to the board the target name selects', () => {
    const { sim, ble, phone } = setup({ phone: { targetName: 'Other' } });
    startAdvertising(ble);
    run(sim, 6000);
    expect(phone.getState().connected).toBe(false);
    expect(keys(sim)).toContain('phone:ble-no-adv');
    expect(sim.circuit.getDiagnostics().find((d) => d.key === 'phone:ble-no-adv')!.message).toContain('ESP32-Sim-BLE');
  });

  it('discovers the table and subscribes to the notifiable characteristics', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);

    const state = phone.getState();
    const services = state.services as { uuid: string; characteristics: { uuid: string; props: string[] }[] }[];
    expect(services).toHaveLength(1);
    expect(services[0].uuid).toBe(normalizeBleUuid(NUS));
    expect(services[0].characteristics.map((c) => c.props)).toEqual([['write'], ['notify']]);
    const events = drain(ble);
    const subscribe = events.find((e) => e[0] === 4)!;
    expect([subscribe[1] | (subscribe[2] << 8), subscribe[3]]).toEqual([TX_ID, 1]);
    expect(ble.getState().subscribed).toEqual([TX_ID]);
  });

  it('delivers notifications in order, 10-30 ms after the call', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);

    const started = sim.now;
    for (const text of ['one', 'two', 'three']) {
      setValue(ble, TX_ID, bytes(text));
      expect(notify(ble, TX_ID).status).toBe(0);
    }
    run(sim, 9);
    expect(lines(phone)).toEqual([]);
    run(sim, 200);
    expect(lines(phone)).toEqual(['one', 'two', 'three']);
    expect(sim.now - started).toBeGreaterThan(10 * NS_PER_MS);
  });

  it('shows binary notifications as hex and keeps ten lines', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    setValue(ble, TX_ID, [0x01, 0xff, 0x10]);
    notify(ble, TX_ID);
    run(sim, 100);
    expect(lines(phone)).toEqual(['01 ff 10']);
    for (let i = 0; i < 14; i++) {
      setValue(ble, TX_ID, bytes(`n${i}`));
      notify(ble, TX_ID);
    }
    run(sim, 600);
    expect(lines(phone)).toHaveLength(10);
    expect(lines(phone)[9]).toBe('n13');
  });

  it('writes typed text to the first writable characteristic as a write event', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    drain(ble);

    phone.handleInput('text', undefined, 'send', 'led on');
    run(sim, 100);
    const write = drain(ble).find((e) => e[0] === 3)!;
    expect(write[1] | (write[2] << 8)).toBe(RX_ID);
    expect(new TextDecoder().decode(write.subarray(3))).toBe('led on');
  });

  it('splits long text into MTU - 3 sized writes', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    drain(ble);

    phone.handleInput('text', undefined, 'send', 'a'.repeat(45));
    run(sim, 300);
    const sizes = drain(ble)
      .filter((e) => e[0] === 3)
      .map((e) => e.length - 3);
    expect(sizes).toEqual([20, 20, 5]);
  });

  it('truncates a notification to MTU - 3 bytes and says so once', () => {
    const { sim, ble, phone, warnings } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    setValue(ble, TX_ID, bytes('0123456789abcdefghijKLMNOPQRST'));
    notify(ble, TX_ID);
    notify(ble, TX_ID);
    run(sim, 200);
    expect(lines(phone)).toEqual(['0123456789abcdefghij', '0123456789abcdefghij']);
    expect(warnings.filter((w) => w.key === 'ble-mtu')).toHaveLength(1);
    expect(warnings.find((w) => w.key === 'ble-mtu')!.level).toBe('info');
  });

  it('carries the full value once the sketch raised the MTU (phone asks for 247)', () => {
    const { sim, ble, phone, warnings } = setup();
    ble.handle(MBOX_OP_BLE_MTU, new Uint8Array([0x05, 0x02]));
    startAdvertising(ble);
    run(sim, 1500);
    expect(phone.getState().mtu).toBe(247);
    setValue(ble, TX_ID, bytes('x'.repeat(200)));
    notify(ble, TX_ID);
    run(sim, 100);
    expect(lines(phone)[0]).toHaveLength(200);
    expect(warnings.some((w) => w.key === 'ble-mtu')).toBe(false);
  });

  it('reads a characteristic by uuid and shows the value', () => {
    const readable = { uuid: '180f', chars: [{ id: 7, uuid: '2a19', props: PROP_READ, value: '87' }] };
    const { sim, ble, phone } = setup();
    startAdvertising(ble, [NUS_SERVICE, readable]);
    run(sim, 1500);
    drain(ble);

    phone.handleInput('text', undefined, 'read', '2a19');
    run(sim, 200);
    expect(lines(phone)).toEqual(['R 2a19: 87']);
    const read = drain(ble).find((e) => e[0] === 5)!;
    expect(read[1]).toBe(7);

    setValue(ble, 7, bytes('66'));
    phone.handleInput('text', undefined, 'read', '*');
    run(sim, 200);
    expect(lines(phone)[1]).toBe('R 2a19: 66');
  });

  it('warns about a notify nobody subscribed to, only as information and only once', () => {
    const { sim, ble, phone, warnings } = setup();
    expect(notify(ble, TX_ID).status).toBe(1);
    startAdvertising(ble);
    run(sim, 2000);
    ble.subscribe(phone, TX_ID, 0);
    expect(notify(ble, TX_ID).status).toBe(1);
    expect(notify(ble, TX_ID).status).toBe(1);
    const warns = warnings.filter((w) => w.key.startsWith('ble-notify-nosub'));
    expect(warns).toHaveLength(1);
    expect(warns[0].level).toBe('info');
  });

  it('drops the link when extraDistance puts the phone out of range', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    drain(ble);
    expect(phone.getState().connected).toBe(true);

    phone.handleInput('set', 200, 'extraDistance');
    run(sim, 500);
    expect(phone.getState().connected).toBe(true);
    run(sim, 1500);
    expect(phone.getState().connected).toBe(false);
    expect(ble.connected).toBe(false);
    expect(drain(ble).map((e) => e[0])).toContain(2);
    expect(keys(sim)).toContain('phone:ble-range');
  });

  it('does not connect from out of range and reports it', () => {
    const { sim, ble, phone } = setup({ phoneX: 20000 });
    startAdvertising(ble);
    run(sim, 6000);
    expect(phone.getState().connected).toBe(false);
    expect(keys(sim)).toContain('phone:ble-range');
  });

  it('warns when nobody advertises', () => {
    const { sim, phone } = setup();
    run(sim, 4000);
    expect(keys(sim)).not.toContain('phone:ble-no-adv');
    run(sim, 2000);
    expect(phone.getState().connected).toBe(false);
    expect(keys(sim)).toContain('phone:ble-no-adv');
  });

  it('warns when advertising is not restarted after a disconnect', () => {
    const { sim, ble, warnings } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    expect(ble.handle(MBOX_OP_BLE_DISCONNECT, new Uint8Array()).status).toBe(0);
    run(sim, 2500);
    expect(warnings.some((w) => w.key === 'ble-readvertise')).toBe(false);
    run(sim, 1000);
    const warning = warnings.find((w) => w.key === 'ble-readvertise')!;
    expect(warning.level).toBe('warning');
    expect(warning.hint).toContain('startAdvertising');
  });

  it('reconnects after the sketch restarts advertising and stays quiet', () => {
    const { sim, ble, phone, warnings } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    ble.handle(MBOX_OP_BLE_DISCONNECT, new Uint8Array());
    expect(phone.getState().connected).toBe(false);
    ble.handle(MBOX_OP_BLE_ADV, new Uint8Array([1, 0]));
    run(sim, 4000);
    expect(phone.getState().connected).toBe(true);
    expect(warnings.some((w) => w.key === 'ble-readvertise')).toBe(false);
  });

  it('drops the link and stops advertising on a power cycle', () => {
    const { sim, ble, phone } = setup();
    startAdvertising(ble);
    run(sim, 1500);
    ble.reset();
    expect(phone.getState().connected).toBe(false);
    expect(ble.isAdvertising).toBe(false);
    run(sim, 2000);
    expect(phone.getState().connected).toBe(false);
  });

  it('works on the ESP32-C3 board too', () => {
    const sim = new Simulation();
    const board = new Esp32Board('c3', ESP32C3_DEVKIT);
    sim.addPart(board);
    const phone = new BlePhone('phone');
    phone.canvasPosition = { x: 200, y: 0 };
    sim.addPart(phone);
    startAdvertising(board.bleDevice);
    run(sim, 1500);
    expect(phone.getState().connected).toBe(true);
    expect(board.getState().ble).toMatchObject({ connected: true, peer: 'phone' });

    board.handleInput('set', 300, 'extraDistance');
    run(sim, 2500);
    expect(phone.getState().connected).toBe(false);
  });
});
