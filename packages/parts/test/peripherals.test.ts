import { describe, expect, it } from 'vitest';
import { Part, RAIL_RESISTANCE, Simulation, UartRx, UartTx, ms, us } from '@sim/core';
import { Ax12a, Dht22, E32, MotorShield, Qtr8A, Qtr8Rc, SbusReceiver, sbusFrame } from '@sim/parts';

class Supply extends Part {
  constructor(id: string, volts: number) {
    super(id, 'supply');
    this.addPin('V').drive(volts, RAIL_RESISTANCE);
    this.addPin('GND').drive(0, RAIL_RESISTANCE);
  }
}

/** Stand-in for an MCU: free pins the test drives or listens to. */
class Rig extends Part {
  constructor(id: string, ...names: string[]) {
    super(id, 'rig');
    names.forEach((n) => this.addPin(n));
  }
}

function build(volts: number, parts: Part[], wires: [string, string][]): Simulation {
  const sim = new Simulation();
  sim.addPart(new Supply('ps', volts));
  parts.forEach((p) => sim.addPart(p));
  wires.forEach(([a, b]) => sim.connect(a, b));
  sim.circuit.build();
  sim.runFor(ms(1));
  return sim;
}

const bytesOf = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));

describe('DHT11', () => {
  it('sends whole degrees and percent with a valid checksum', () => {
    const dht = new Dht22('dht', 23.7, 55.4, 'dht11');
    const f = dht.frame();
    expect(f.slice(0, 4)).toEqual([55, 0, 23, 0]);
    expect(f[4]).toBe((55 + 23) & 0xff);
    dht.handleInput('set', 80, 'temperature');
    dht.handleInput('set', 5, 'humidity');
    expect(dht.getState()).toMatchObject({ temperature: 50, humidity: 20 });
  });
});

describe('QTR-8RC', () => {
  const dischargeTime = (reflectance: number, emittersOn = true): number => {
    const qtr = new Qtr8Rc('qtr');
    const rig = new Rig('mcu', 'S', 'LED');
    const sim = build(5, [qtr, rig], [
      ['ps.V', 'qtr.VCC'],
      ['ps.GND', 'qtr.GND'],
      ['mcu.S', 'qtr.3'],
      ['mcu.LED', 'qtr.LEDON'],
    ]);
    qtr.handleInput('set', reflectance, 'r3');
    if (!emittersOn) rig.pin('LED').drive(0);
    let fell = -1;
    let released = -1;
    qtr.pin('3').onChange((p) => {
      if (released >= 0 && fell < 0 && p.voltage < 1.65) fell = sim.now - released;
    });
    rig.pin('S').drive(5, 20);
    sim.runFor(us(10));
    expect(qtr.pin('3').voltage).toBeGreaterThan(4.5);
    rig.pin('S').release();
    released = sim.now;
    sim.runFor(ms(30));
    return fell;
  };

  it('discharges faster over a white surface than over a black one', () => {
    const white = dischargeTime(1);
    const black = dischargeTime(0);
    expect(white).toBeGreaterThan(us(40));
    expect(white).toBeLessThan(us(120));
    expect(black).toBeGreaterThan(us(2300));
    expect(black).toBeLessThan(us(2700));
  });

  it('keeps the line high far beyond the library timeout when the emitters are off', () => {
    expect(dischargeTime(1, false)).toBeGreaterThan(ms(10));
  });

  it('reads low while the MCU holds the pin low', () => {
    const qtr = new Qtr8Rc('qtr');
    const rig = new Rig('mcu', 'S');
    const sim = build(5, [qtr, rig], [['ps.V', 'qtr.VCC'], ['ps.GND', 'qtr.GND'], ['mcu.S', 'qtr.1']]);
    rig.pin('S').drive(0, 20);
    sim.runFor(us(100));
    expect(qtr.pin('1').voltage).toBeLessThan(0.1);
  });
});

describe('QTR-8A', () => {
  it('outputs a voltage that rises as the surface gets darker', () => {
    const qtr = new Qtr8A('qtr');
    const sim = build(5, [qtr], [['ps.V', 'qtr.VCC'], ['ps.GND', 'qtr.GND']]);
    qtr.handleInput('set', 1, 'r1');
    qtr.handleInput('set', 0, 'r2');
    qtr.handleInput('set', 0.5, 'r3');
    sim.runFor(ms(1));
    expect(qtr.pin('1').voltage).toBeCloseTo(0, 1);
    expect(qtr.pin('2').voltage).toBeCloseTo(4.75, 1);
    expect(qtr.pin('3').voltage).toBeCloseTo(2.375, 1);
  });
});

describe('E32', () => {
  const link = (m0Level: 'GND' | 'V') => {
    const a = new E32('e32a');
    const b = new E32('e32b');
    const mcuA = new Rig('mcua', 'TX', 'RX');
    const mcuB = new Rig('mcub', 'TX', 'RX');
    const wires: [string, string][] = [];
    for (const m of ['e32a', 'e32b']) wires.push(['ps.V', `${m}.VCC`], ['ps.GND', `${m}.GND`], [`ps.${m0Level}`, `${m}.M0`], [`ps.${m0Level}`, `${m}.M1`]);
    wires.push(['mcua.TX', 'e32a.RXD'], ['mcua.RX', 'e32a.TXD'], ['mcub.TX', 'e32b.RXD'], ['mcub.RX', 'e32b.TXD']);
    const sim = build(5, [a, b, mcuA, mcuB], wires);
    return { sim, a, b, mcuA, mcuB };
  };

  const listen = (sim: Simulation, pin: ReturnType<Rig['pin']>, baud: number, store: number[]): UartRx => new UartRx(sim, pin, baud, (byte) => store.push(byte), 5);

  it('answers the C1 C1 C1 read-parameters command in sleep mode', () => {
    const { sim, mcuA } = link('V');
    sim.runFor(ms(100));
    const received: number[] = [];
    listen(sim, mcuA.pin('RX'), 9600, received);
    const tx = new UartTx(sim, mcuA.pin('TX'), 9600);
    tx.idle();
    [0xc1, 0xc1, 0xc1].forEach((b) => tx.send(b));
    sim.runFor(ms(100));
    expect(received).toEqual([0xc0, 0x00, 0x00, 0x1a, 0x17, 0x44]);
  });

  it('stores parameters written with C0 in sleep mode', () => {
    const { sim, a, mcuA } = link('V');
    sim.runFor(ms(100));
    const tx = new UartTx(sim, mcuA.pin('TX'), 9600);
    tx.idle();
    [0xc0, 0x12, 0x34, 0x1a, 0x05, 0x44].forEach((b) => tx.send(b));
    sim.runFor(ms(100));
    expect(a.address).toBe(0x1234);
    expect(a.channel).toBe(5);
  });

  it('carries transparent data between two modules and pulses AUX low while busy', () => {
    const { sim, a, mcuA, mcuB } = link('GND');
    sim.runFor(ms(200));
    expect(a.aux.voltage).toBeGreaterThan(3);
    const received: number[] = [];
    listen(sim, mcuB.pin('RX'), 9600, received);
    const tx = new UartTx(sim, mcuA.pin('TX'), 9600);
    tx.idle();
    bytesOf('HELLO ROCKET').forEach((b) => tx.send(b));
    let auxLow = false;
    a.aux.onChange((p) => {
      if (p.voltage < 1) auxLow = true;
    });
    sim.runFor(ms(1500));
    expect(String.fromCharCode(...received)).toBe('HELLO ROCKET');
    expect(auxLow).toBe(true);
    expect(a.aux.voltage).toBeGreaterThan(3);
  });

  it('does not deliver to a module on another channel', () => {
    const { sim, b, mcuA, mcuB } = link('GND');
    b.params[3] = 0x18;
    sim.runFor(ms(200));
    const received: number[] = [];
    listen(sim, mcuB.pin('RX'), 9600, received);
    const tx = new UartTx(sim, mcuA.pin('TX'), 9600);
    tx.idle();
    bytesOf('X').forEach((b2) => tx.send(b2));
    sim.runFor(ms(800));
    expect(received).toEqual([]);
  });
});

describe('SBUS receiver', () => {
  it('packs 16 channels of 11 bits plus flags into a 25-byte frame', () => {
    const channels = Array.from({ length: 16 }, (_, i) => 172 + i * 100);
    const frame = sbusFrame(channels, { failsafe: true, ch17: true });
    expect(frame).toHaveLength(25);
    expect(frame[0]).toBe(0x0f);
    expect(frame[23]).toBe(0x09);
    let bits = 0;
    let acc = 0;
    const decoded: number[] = [];
    for (const byte of frame.slice(1, 23)) {
      acc |= byte << bits;
      bits += 8;
      while (bits >= 11) {
        decoded.push(acc & 0x7ff);
        acc >>= 11;
        bits -= 11;
      }
    }
    expect(decoded).toEqual(channels);
  });

  it('sends 8E2 frames at 100000 baud every 14 ms that a UART with even parity decodes', () => {
    const rx = new SbusReceiver('rc', false, true);
    const rig = new Rig('mcu', 'RX');
    const sim = build(5, [rx, rig], [['ps.V', 'rc.VCC'], ['ps.GND', 'rc.GND'], ['mcu.RX', 'rc.SBUS']]);
    rx.handleInput('set', 1500, 'ch3');
    rx.handleInput('set', 1, 'failsafe');
    const bytes: number[] = [];
    const uart = new UartRx(sim, rig.pin('RX'), 100_000, (b) => bytes.push(b), 3.3);
    uart.parity = 'even';
    sim.runFor(ms(60));
    expect(uart.parityErrors).toBe(0);
    expect(uart.framingErrors).toBe(0);
    expect(bytes.length).toBeGreaterThanOrEqual(75);
    const frame = bytes.slice(0, 25);
    expect(frame[0]).toBe(0x0f);
    expect(frame[24]).toBe(0x00);
    expect(frame[23] & 0x08).toBe(0x08);
    const ch3 = ((frame[3] >> 6) | (frame[4] << 2) | (frame[5] << 10)) & 0x7ff;
    expect(ch3).toBe(1500);
  });

  it('inverts the line when `inverted` is set (idle low)', () => {
    const rx = new SbusReceiver('rc', true, true);
    const rig = new Rig('mcu', 'RX');
    const sim = build(5, [rx, rig], [['ps.V', 'rc.VCC'], ['ps.GND', 'rc.GND'], ['mcu.RX', 'rc.SBUS']]);
    expect(rig.pin('RX').voltage).toBeLessThan(0.5);
    sim.runFor(ms(5));
  });
});

describe('AX-12A', () => {
  const rig = () => {
    const servo = new Ax12a('ax', 3);
    const mcu = new Rig('mcu', 'TX', 'RX');
    const sim = build(12, [servo, mcu], [['ps.V', 'ax.VCC'], ['ps.GND', 'ax.GND'], ['mcu.TX', 'ax.TX'], ['mcu.RX', 'ax.RX']]);
    const reply: number[] = [];
    new UartRx(sim, mcu.pin('RX'), 1_000_000, (b) => reply.push(b), 5);
    const tx = new UartTx(sim, mcu.pin('TX'), 1_000_000);
    tx.idle();
    const send = (id: number, instruction: number, ...params: number[]): void => {
      const body = [id, params.length + 2, instruction, ...params];
      const checksum = ~body.reduce((a, b) => a + b, 0) & 0xff;
      [0xff, 0xff, ...body, checksum].forEach((b) => tx.send(b));
    };
    return { servo, sim, reply, send };
  };

  it('answers PING and READ with valid status packets', () => {
    const { sim, reply, send } = rig();
    send(3, 1);
    sim.runFor(ms(2));
    expect(reply).toEqual([0xff, 0xff, 3, 2, 0, 0xfa]);
    reply.length = 0;
    send(3, 2, 36, 2); // present position
    sim.runFor(ms(2));
    expect(reply.slice(0, 5)).toEqual([0xff, 0xff, 3, 4, 0]);
    expect(reply[5] | (reply[6] << 8)).toBe(512);
  });

  it('ignores packets for other ids and replies nothing to broadcast writes', () => {
    const { sim, reply, send } = rig();
    send(7, 1);
    send(254, 3, 25, 1);
    sim.runFor(ms(3));
    expect(reply).toEqual([]);
  });

  it('moves to the goal position at the commanded speed and enables torque', () => {
    const { servo, sim, reply, send } = rig();
    send(3, 3, 32, 100, 0); // moving speed 100 -> 11 rpm
    send(3, 3, 30, 0x00, 0x03); // goal 768
    sim.runFor(ms(5));
    expect(reply.filter((b) => b === 0xff).length).toBe(4);
    expect(servo.getState().torque).toBe(true);
    expect(servo.getState().moving).toBe(true);
    sim.runFor(ms(500));
    const mid = Number(servo.getState().position);
    expect(mid).toBeGreaterThan(512 + 80);
    expect(mid).toBeLessThan(768);
    sim.runFor(ms(2000));
    expect(servo.getState().position).toBe(768);
    expect(servo.getState().moving).toBe(false);
  });

  it('reports the supply as present voltage and honours the temperature input', () => {
    const { servo, sim, reply, send } = rig();
    servo.handleInput('set', 61, 'temperature');
    send(3, 2, 42, 2);
    sim.runFor(ms(2));
    expect(reply[5]).toBe(120);
    expect(reply[6]).toBe(61);
  });

  it('changes id with a WRITE to register 3', () => {
    const { servo, sim, reply, send } = rig();
    send(3, 3, 3, 9);
    sim.runFor(ms(2));
    expect(servo.servoId).toBe(9);
    reply.length = 0;
    send(9, 1);
    sim.runFor(ms(2));
    expect(reply[2]).toBe(9);
  });
});

describe('motor shield (L293D + 74HC595)', () => {
  const shift = (sim: Simulation, mcu: Rig, value: number): void => {
    mcu.pin('LATCH').drive(0, 20);
    for (let i = 7; i >= 0; i--) {
      mcu.pin('CLK').drive(0, 20);
      mcu.pin('SER').drive((value >> i) & 1 ? 5 : 0, 20);
      mcu.pin('CLK').drive(5, 20);
    }
    mcu.pin('LATCH').drive(5, 20);
    sim.runFor(us(10));
  };

  it('latches direction bits and drives each H-bridge only while its PWM pin is high', () => {
    const shield = new MotorShield('shield');
    const mcu = new Rig('mcu', 'LATCH', 'CLK', 'SER', 'EN', 'PWM1');
    const sim = build(9, [shield, mcu], [
      ['ps.V', 'shield.VIN'],
      ['ps.GND', 'shield.GND'],
      ['mcu.LATCH', 'shield.DIR_LATCH'],
      ['mcu.CLK', 'shield.DIR_CLK'],
      ['mcu.SER', 'shield.DIR_SER'],
      ['mcu.EN', 'shield.DIR_EN'],
      ['mcu.PWM1', 'shield.PWM1'],
    ]);
    mcu.pin('EN').drive(0, 20);
    mcu.pin('PWM1').drive(5, 20);
    shift(sim, mcu, 1 << 2); // MOTOR1_A
    expect(shield.pin('M1A').voltage).toBeCloseTo(9 - 1.4, 0);
    expect(shield.pin('M1B').voltage).toBeLessThan(1);
    shift(sim, mcu, 1 << 3); // MOTOR1_B
    expect(shield.pin('M1A').voltage).toBeLessThan(1);
    expect(shield.pin('M1B').voltage).toBeCloseTo(9 - 1.4, 0);
    mcu.pin('PWM1').drive(0, 20);
    sim.runFor(us(10));
    expect(shield.pin('M1B').floating).toBe(true);
    mcu.pin('PWM1').drive(5, 20);
    mcu.pin('EN').drive(5, 20);
    sim.runFor(us(10));
    expect(shield.pin('M1B').voltage).toBeLessThan(1);
  });
});
