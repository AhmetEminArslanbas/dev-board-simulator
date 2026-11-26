import { describe, expect, it } from 'vitest';
import { NS_PER_MS, Simulation } from '@sim/core';
import { Esp32EspNow, formatMac } from '../src/espnow';
import { MBOX_OP_ESPNOW_INIT, MBOX_OP_ESPNOW_POLL, MBOX_OP_ESPNOW_SEND, PENDING_ESPNOW, WifiWarning, boardMac } from '../src/mailbox';

const BROADCAST = new Uint8Array(6).fill(0xff);

interface Node {
  radio: Esp32EspNow;
  notified: number[];
  warnings: WifiWarning[];
}

/** Boards at 1 px = 1 cm: `x` in px gives the distance between them. */
function setup(positions: Record<string, number>) {
  const sim = new Simulation();
  const nodes: Record<string, Node> = {};
  const all = () => Object.values(nodes).map((n) => n.radio);
  for (const [id, x] of Object.entries(positions)) {
    const notified: number[] = [];
    const warnings: WifiWarning[] = [];
    const radio = new Esp32EspNow(sim, { id, canvasPosition: { x, y: 0 } }, boardMac(id), (b) => notified.push(b), (w) => warnings.push(w), all);
    nodes[id] = { radio, notified, warnings };
  }
  return { sim, nodes };
}

const init = (radio: Esp32EspNow, channel = 1) => radio.handle(MBOX_OP_ESPNOW_INIT, new Uint8Array([1, channel]));
const send = (radio: Esp32EspNow, dst: Uint8Array, data: number[], channel = 1) =>
  radio.handle(MBOX_OP_ESPNOW_SEND, new Uint8Array([...dst, channel, ...data]));
const poll = (radio: Esp32EspNow) => radio.handle(MBOX_OP_ESPNOW_POLL, new Uint8Array());

function drain(radio: Esp32EspNow) {
  const events: Uint8Array[] = [];
  for (let r = poll(radio); r.status === 1; r = poll(radio)) events.push(r.rx!);
  return events;
}

describe('ESP32 ESP-NOW mailbox and radio', () => {
  it('delivers a unicast frame and reports success to the sender', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio);
    init(nodes.b.radio);
    expect(send(nodes.a.radio, boardMac('b'), [1, 2, 3]).status).toBe(0);
    sim.runFor(20 * NS_PER_MS);

    expect(nodes.b.notified).toContain(PENDING_ESPNOW);
    const [received] = drain(nodes.b.radio);
    expect(received[0]).toBe(1);
    expect([...received.subarray(1, 7)]).toEqual([...boardMac('a')]);
    expect([...received.subarray(7, 13)]).toEqual([...boardMac('b')]);
    expect(received[14] | (received[15] << 8)).toBe(3);
    expect([...received.subarray(16)]).toEqual([1, 2, 3]);

    const [result] = drain(nodes.a.radio);
    expect([result[0], result[7]]).toEqual([2, 0]);
    expect(nodes.a.radio.stats).toMatchObject({ sent: 1, lost: 0 });
    expect(nodes.b.radio.stats.received).toBe(1);
  });

  it('broadcasts to every listening board and always reports success', () => {
    const { sim, nodes } = setup({ a: 0, b: 300, c: 500 });
    for (const node of Object.values(nodes)) init(node.radio);
    send(nodes.a.radio, BROADCAST, [9]);
    sim.runFor(20 * NS_PER_MS);
    expect(drain(nodes.b.radio)).toHaveLength(1);
    expect(drain(nodes.c.radio)).toHaveLength(1);
    expect(drain(nodes.a.radio).map((e) => e[7])).toEqual([0]);
  });

  it('refuses frames before init and oversized payloads', () => {
    const { nodes } = setup({ a: 0 });
    expect(send(nodes.a.radio, BROADCAST, [1]).status).toBe(1);
    init(nodes.a.radio);
    expect(send(nodes.a.radio, BROADCAST, new Array(251).fill(0)).status).toBe(1);
    expect(send(nodes.a.radio, BROADCAST, new Array(250).fill(0)).status).toBe(0);
  });

  it('fails and explains a unicast to a MAC no board has', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio);
    init(nodes.b.radio);
    send(nodes.a.radio, new Uint8Array([0x24, 0x0a, 0xc4, 1, 2, 4]), [1]);
    sim.runFor(20 * NS_PER_MS);
    expect(drain(nodes.a.radio)[0][7]).toBe(1);
    const warning = nodes.a.warnings.find((w) => w.key.startsWith('espnow-nomac-'));
    expect(warning?.message).toContain('24:0A:C4:01:02:04');
    expect(warning?.hint).toContain(`b = ${formatMac(boardMac('b'))}`);
    expect(nodes.a.radio.stats.lost).toBe(1);
  });

  it('warns when the target has not started ESP-NOW', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio);
    send(nodes.a.radio, boardMac('b'), [1]);
    sim.runFor(20 * NS_PER_MS);
    expect(drain(nodes.a.radio)[0][7]).toBe(1);
    expect(nodes.a.warnings.some((w) => w.key.startsWith('espnow-notinit-'))).toBe(true);
  });

  it('fails across channels and says so', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio, 1);
    init(nodes.b.radio, 6);
    send(nodes.a.radio, boardMac('b'), [1], 1);
    sim.runFor(20 * NS_PER_MS);
    expect(drain(nodes.a.radio)[0][7]).toBe(1);
    expect(drain(nodes.b.radio)).toHaveLength(0);
    expect(nodes.a.warnings.find((w) => w.key.startsWith('espnow-channel-'))?.message).toContain('kanal uyuşmazlığı');
  });

  it('fails out of range and recovers when the boards come closer', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio);
    init(nodes.b.radio);
    nodes.a.radio.extraDistanceM = 2000;
    send(nodes.a.radio, boardMac('b'), [1]);
    sim.runFor(50 * NS_PER_MS);
    expect(drain(nodes.a.radio)[0][7]).toBe(1);
    expect(drain(nodes.b.radio)).toHaveLength(0);
    const warning = nodes.a.warnings.find((w) => w.key.startsWith('espnow-range-'));
    expect(warning?.message).toMatch(/menzil dışında \(\d+ m, sinyal -\d+ dBm/);
    expect(warning?.hint).toContain('Ek mesafe');

    nodes.a.radio.extraDistanceM = 0;
    send(nodes.a.radio, boardMac('b'), [2]);
    sim.runFor(50 * NS_PER_MS);
    expect(drain(nodes.a.radio)[0][7]).toBe(0);
    expect(drain(nodes.b.radio)).toHaveLength(1);
  });

  it('drops queues and turns the radio off on reset', () => {
    const { sim, nodes } = setup({ a: 0, b: 300 });
    init(nodes.a.radio);
    init(nodes.b.radio);
    send(nodes.a.radio, boardMac('b'), [1]);
    nodes.a.radio.reset();
    nodes.b.radio.reset();
    sim.runFor(20 * NS_PER_MS);
    expect(poll(nodes.a.radio).status).toBe(0);
    expect(poll(nodes.b.radio).status).toBe(0);
    expect(nodes.b.radio.isEnabled).toBe(false);
    expect(send(nodes.a.radio, boardMac('b'), [1]).status).toBe(1);
  });
});
