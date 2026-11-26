import { describe, expect, it } from 'vitest';
import { NS_PER_MS, Part, Simulation } from '@sim/core';
import { BtEndpointHost, BtPhone, BtPhoneOptions, Hc06, Hc06Options } from '@sim/parts';
import { Esp32BtSerial } from '../src/bt-serial';
import {
  MBOX_OP_BT_CONNECT,
  MBOX_OP_BT_DISCONNECT,
  MBOX_OP_BT_INIT,
  MBOX_OP_BT_PIN,
  MBOX_OP_BT_POLL,
  MBOX_OP_BT_SEND,
  PENDING_BT,
  WifiWarning,
  boardMac,
} from '../src/mailbox';

class FakeBoard extends Part implements BtEndpointHost {
  btEndpoint!: Esp32BtSerial;
  constructor(id: string) {
    super(id, 'fake-esp32');
  }
}

const encode = (text: string): number[] => [...new TextEncoder().encode(text)];

function setup(options: { classic?: boolean; phone?: BtPhoneOptions; phoneX?: number } = {}) {
  const sim = new Simulation();
  const notified: number[] = [];
  const warnings: WifiWarning[] = [];
  const board = new FakeBoard('esp');
  board.btEndpoint = new Esp32BtSerial(board, boardMac('esp'), options.classic ?? true, (b) => notified.push(b), (w) => warnings.push(w));
  sim.addPart(board);
  board.btEndpoint.attach(sim);
  const phone = new BtPhone('phone', options.phone);
  phone.canvasPosition = { x: options.phoneX ?? 300, y: 0 };
  sim.addPart(phone);
  return { sim, bt: board.btEndpoint, phone, notified, warnings };
}

const begin = (bt: Esp32BtSerial, name = 'ESP32-Sim', master = false) =>
  bt.handle(MBOX_OP_BT_INIT, new Uint8Array([1, master ? 1 : 0, ...encode(name)]));

function drain(bt: Esp32BtSerial): Uint8Array[] {
  const events: Uint8Array[] = [];
  for (let r = bt.handle(MBOX_OP_BT_POLL, new Uint8Array()); r.status === 1; r = bt.handle(MBOX_OP_BT_POLL, new Uint8Array())) events.push(r.rx!);
  return events;
}

const dataOf = (events: Uint8Array[]): string =>
  new TextDecoder().decode(Uint8Array.from(events.filter((e) => e[0] === 3).flatMap((e) => [...e.subarray(1)])));

describe('ESP32 BluetoothSerial mailbox and link', () => {
  it('links to the phone with the default PIN and carries bytes both ways', () => {
    const { sim, bt, phone, notified } = setup({ phone: { autoSend: 'on' } });
    expect(begin(bt).status).toBe(0);
    sim.runFor(1500 * NS_PER_MS);

    expect(bt.connected).toBe(true);
    expect(notified).toContain(PENDING_BT);
    const events = drain(bt);
    expect(events[0][0]).toBe(1);
    expect(events[0][1]).toBe(0);
    expect(dataOf(events)).toBe('on\n');

    expect(bt.handle(MBOX_OP_BT_SEND, new Uint8Array(encode('LED on\r\n'))).status).toBe(8);
    sim.runFor(100 * NS_PER_MS);
    expect(phone.getState().lines).toContain('LED on');
  });

  it('does not link on a PIN mismatch and says so', () => {
    const { sim, bt, warnings } = setup({ phone: { pin: '0000' } });
    begin(bt);
    sim.runFor(4000 * NS_PER_MS);
    expect(bt.connected).toBe(false);
    const warning = warnings.find((w) => w.key.startsWith('bt-pin-'));
    expect(warning?.message).toContain('PIN uyuşmazlığı');
    expect(warning?.hint).toContain('setPin');
  });

  it('links after setPin matches the phone PIN', () => {
    const { sim, bt } = setup({ phone: { pin: '4321' } });
    bt.handle(MBOX_OP_BT_PIN, new Uint8Array(encode('4321')));
    begin(bt);
    sim.runFor(1500 * NS_PER_MS);
    expect(bt.connected).toBe(true);
  });

  it('refuses to start on the ESP32-C3', () => {
    const { bt, warnings } = setup({ classic: false });
    expect(begin(bt).status).toBe(1);
    expect(bt.isEnabled).toBe(false);
    const warning = warnings.find((w) => w.key === 'bt-unsupported');
    expect(warning?.message).toContain('ESP32-C3');
    expect(warning?.hint).toContain('BLE');
  });

  it('connects as master to an HC-06 by name and by address', () => {
    for (const byName of [true, false]) {
      const sim = new Simulation();
      const board = new FakeBoard('esp');
      const bt = new Esp32BtSerial(board, boardMac('esp'), true, () => {}, () => {});
      board.btEndpoint = bt;
      sim.addPart(board);
      bt.attach(sim);
      const hc06 = new Hc06('hc', { name: 'linvor' } as Hc06Options);
      hc06.canvasPosition = { x: 300, y: 0 };
      sim.addPart(hc06);
      hc06.pin('VCC').drive(5, 10);
      hc06.pin('GND').drive(0, 10);
      begin(bt, 'master', true);
      const target = byName ? [0, ...encode('linvor')] : [1, ...(hc06.btAddress.match(/../g) ?? []).map((p) => parseInt(p, 16))];
      expect(bt.handle(MBOX_OP_BT_CONNECT, new Uint8Array(target)).status).toBe(0);
      sim.runFor(2500 * NS_PER_MS);
      expect(bt.connected).toBe(true);
      expect(drain(bt)[0].slice(0, 2)).toEqual(new Uint8Array([1, 1]));
      bt.handle(MBOX_OP_BT_DISCONNECT, new Uint8Array());
      expect(bt.connected).toBe(false);
    }
  });

  it('rejects a connect to an unknown name and lists the modules', () => {
    const sim = new Simulation();
    const warnings: WifiWarning[] = [];
    const board = new FakeBoard('esp');
    const bt = new Esp32BtSerial(board, boardMac('esp'), true, () => {}, (w) => warnings.push(w));
    board.btEndpoint = bt;
    sim.addPart(board);
    bt.attach(sim);
    const hc06 = new Hc06('hc');
    sim.addPart(hc06);
    begin(bt, 'master', true);
    expect(bt.handle(MBOX_OP_BT_CONNECT, new Uint8Array([0, ...encode('nope')])).status).toBe(1);
    expect(warnings.find((w) => w.key.startsWith('bt-notfound-'))?.hint).toContain('linvor');
  });

  it('drops the link when extra distance puts the phone out of range, and on end/reset', () => {
    const { sim, bt, phone, notified } = setup();
    begin(bt);
    sim.runFor(1500 * NS_PER_MS);
    expect(bt.connected).toBe(true);
    drain(bt);

    phone.handleInput('set', 50, 'extraDistance');
    bt.handle(MBOX_OP_BT_SEND, new Uint8Array(encode('x')));
    notified.length = 0;
    sim.runFor(500 * NS_PER_MS);
    expect(bt.connected).toBe(false);
    expect(drain(bt).some((e) => e[0] === 2)).toBe(true);

    phone.handleInput('set', 0, 'extraDistance');
    sim.runFor(2500 * NS_PER_MS);
    expect(bt.connected).toBe(true);
    bt.reset();
    expect(bt.connected).toBe(false);
    expect(bt.isEnabled).toBe(false);
  });
});
