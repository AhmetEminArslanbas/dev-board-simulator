import { NS_PER_S, Part, PartInputAction, PartState, ScheduledEvent, UartRx, UartTx, ms, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

const LOGIC_HIGH = 5;
const LINE_RESISTANCE = 100;
const PULL_UP_RESISTANCE = 10_000; // idle RX line: weak so several servos can share it and only the answering one pulls it
const MIN_SUPPLY = 7;
const TABLE_SIZE = 50;
const BROADCAST_ID = 254;
const UNITS_PER_DEGREE = 1023 / 300;
const SPEED_UNITS_PER_S = 2.3; // 1 speed unit = 0.111 rpm = 2.3 position units/s
const MAX_SPEED_UNITS_PER_S = 2350; // speed 0 = no speed control: as fast as the motor goes (~114 rpm)
const TICK = ms(5);
const MAX_PACKET = 143;

const R = {
  ID: 3,
  BAUD: 4,
  RETURN_DELAY: 5,
  CW_LIMIT: 6,
  CCW_LIMIT: 8,
  RETURN_LEVEL: 16,
  TORQUE_ENABLE: 24,
  GOAL_POSITION: 30,
  MOVING_SPEED: 32,
  PRESENT_POSITION: 36,
  PRESENT_SPEED: 38,
  PRESENT_LOAD: 40,
  VOLTAGE: 42,
  TEMPERATURE: 43,
  REGISTERED: 44,
  MOVING: 46,
  LOCK: 47,
} as const;

const INST = { PING: 1, READ: 2, WRITE: 3, REG_WRITE: 4, ACTION: 5, RESET: 6, SYNC_WRITE: 0x83 } as const;
const ERR = { INSTRUCTION: 0x40, CHECKSUM: 0x10, RANGE: 0x08 } as const;

const word = (table: Uint8Array, addr: number): number => table[addr] | (table[addr + 1] << 8);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function defaultTable(id: number): Uint8Array {
  const t = new Uint8Array(TABLE_SIZE);
  const set16 = (addr: number, v: number) => {
    t[addr] = v & 0xff;
    t[addr + 1] = v >> 8;
  };
  set16(0, 12);
  t[2] = 22;
  t[R.ID] = id;
  t[R.BAUD] = 1;
  t[R.RETURN_DELAY] = 250;
  set16(R.CW_LIMIT, 0);
  set16(R.CCW_LIMIT, 1023);
  t[11] = 70;
  t[12] = 60;
  t[13] = 140;
  set16(14, 1023);
  t[R.RETURN_LEVEL] = 2;
  t[17] = 0x24;
  t[18] = 0x24;
  t[26] = 1;
  t[27] = 1;
  t[28] = 32;
  t[29] = 32;
  set16(R.GOAL_POSITION, 512);
  set16(34, 1023);
  set16(R.PRESENT_POSITION, 512);
  t[R.VOLTAGE] = 120;
  t[R.TEMPERATURE] = 30;
  set16(48, 32);
  return t;
}

/**
 * Dynamixel AX-12A servo (protocol 1.0) behind a half-duplex adapter: `TX` takes the MCU's TX line, `RX` goes to the
 * MCU's RX (idle high through a weak pull-up, so several servos can share both lines). Handles PING, READ, WRITE,
 * REG_WRITE/ACTION, RESET and SYNC_WRITE with the real control table, status-return level and return delay; the
 * baud rate follows register 4 (default 1 Mbps). The horn moves from `position` toward the goal at the commanded
 * speed (0 = full speed, ~684 deg/s); writing the goal position switches torque on like the real servo. Present
 * voltage comes from the supply on VCC (needs 7 V or more, 9..12 V nominal). Live inputs: `temperature` (degC),
 * `load` (0..1023). Not modelled: wheel mode, compliance/punch/torque limits, alarms and shutdown.
 */
export class Ax12a extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly tx = this.addPin('TX');
  readonly rx = this.addPin('RX');
  readonly table: Uint8Array;
  temperature = 30;
  load = 0;
  commands = 0;
  private uartRx!: UartRx;
  private uartTx!: UartTx;
  private packet: number[] = [];
  private lastByteAt = 0;
  private position = 512;
  private speedNow = 0;
  private registered: Uint8Array | null = null;
  private registeredAddress = 0;
  private moveTimer: ScheduledEvent | null = null;

  constructor(
    id: string,
    servoId = 1,
    initialPosition = 512,
  ) {
    super(id, 'ax12a');
    watchSupply(this, this.vcc, this.gnd, { name: 'AX-12A', max: Infinity, current: 0.05 });
    this.table = defaultTable(clamp(Math.round(servoId), 0, 253));
    this.position = clamp(initialPosition, 0, 1023);
    this.setWord(R.GOAL_POSITION, this.position);
    this.syncPresent();
    this.vcc.onChange(() => this.updateSupply());
    this.gnd.onChange(() => this.updateSupply());
  }

  protected onAttach(): void {
    this.uartRx = new UartRx(this.sim, this.tx, this.baud, (byte) => this.onByte(byte), LOGIC_HIGH);
    this.uartTx = new UartTx(this.sim, this.rx, this.baud, LOGIC_HIGH, LINE_RESISTANCE);
    this.sim.schedule(0, () => this.updateSupply());
    this.sim.schedule(ms(20), () => {
      if (!this.powered) warnUnpowered(this, 'AX-12A servosunun', 'VCC', '9–12 V harici besleme');
    });
  }

  get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && v >= MIN_SUPPLY && g < 0.8;
  }

  get servoId(): number {
    return this.table[R.ID];
  }

  get baud(): number {
    return 2_000_000 / (this.table[R.BAUD] + 1);
  }

  /** Present position in degrees (0..300). */
  get angle(): number {
    return this.position / UNITS_PER_DEGREE;
  }

  getState(): PartState {
    return {
      powered: this.powered,
      id: this.servoId,
      position: Math.round(this.position),
      angle: this.angle,
      goal: word(this.table, R.GOAL_POSITION),
      speed: word(this.table, R.MOVING_SPEED),
      torque: this.table[R.TORQUE_ENABLE] !== 0,
      moving: this.table[R.MOVING] !== 0,
      temperature: this.temperature,
      load: this.load,
      commands: this.commands,
    };
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'temperature') this.temperature = clamp(value, -20, 100);
    else if (key === 'load') this.load = clamp(Math.round(value), 0, 1023);
    this.syncPresent();
  }

  private setWord(addr: number, v: number): void {
    this.table[addr] = v & 0xff;
    this.table[addr + 1] = (v >> 8) & 0xff;
  }

  private syncPresent(): void {
    this.setWord(R.PRESENT_POSITION, Math.round(this.position));
    this.setWord(R.PRESENT_SPEED, Math.round(this.speedNow));
    this.setWord(R.PRESENT_LOAD, this.load);
    this.table[R.TEMPERATURE] = Math.round(this.temperature);
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    this.table[R.VOLTAGE] = this.powered ? clamp(Math.round((this.vcc.voltage - g) * 10), 0, 255) : 0;
  }

  private updateSupply(): void {
    if (!this.uartTx) return;
    if (this.powered) this.rx.drive(LOGIC_HIGH, PULL_UP_RESISTANCE);
    else this.rx.release();
    this.syncPresent();
  }

  // --- packet reception ---

  private onByte(byte: number): void {
    if (!this.powered) return;
    // A pause of more than a few byte times starts a fresh packet.
    if (this.sim.now - this.lastByteAt > ms(2)) this.packet = [];
    this.lastByteAt = this.sim.now;
    const p = this.packet;
    p.push(byte);
    if (p.length <= 2) {
      if (byte !== 0xff) this.packet = [];
      return;
    }
    if (p.length === 4 && (p[3] < 2 || p[3] > MAX_PACKET)) {
      this.packet = [];
      return;
    }
    if (p.length >= 4 && p.length === p[3] + 4) {
      this.packet = [];
      this.handlePacket(p);
    }
  }

  private handlePacket(p: number[]): void {
    const id = p[2];
    if (id !== this.servoId && id !== BROADCAST_ID) return;
    const sum = p.slice(2, -1).reduce((a, b) => a + b, 0);
    if (((~sum) & 0xff) !== p[p.length - 1]) {
      this.reply(id, ERR.CHECKSUM, []);
      return;
    }
    this.commands++;
    const instruction = p[4];
    const params = p.slice(5, -1);
    const level = this.table[R.RETURN_LEVEL];
    const broadcast = id === BROADCAST_ID;
    switch (instruction) {
      case INST.PING:
        if (!broadcast) this.reply(id, 0, []);
        break;
      case INST.READ: {
        if (broadcast || params.length < 2) return;
        const [address, length] = params;
        const ok = address + length <= TABLE_SIZE;
        this.syncPresent();
        if (level >= 1) this.reply(id, ok ? 0 : ERR.RANGE, ok ? Array.from(this.table.slice(address, address + length)) : []);
        break;
      }
      case INST.WRITE: {
        const ok = params.length >= 2 && params[0] + params.length - 1 <= TABLE_SIZE;
        if (ok) this.writeTable(params[0], params.slice(1));
        if (!broadcast && level >= 2) this.reply(id, ok ? 0 : ERR.RANGE, []);
        break;
      }
      case INST.REG_WRITE:
        this.registered = Uint8Array.from(params.slice(1));
        this.registeredAddress = params[0] ?? 0;
        this.table[R.REGISTERED] = 1;
        if (!broadcast && level >= 2) this.reply(id, 0, []);
        break;
      case INST.ACTION:
        if (this.registered) {
          this.writeTable(this.registeredAddress, Array.from(this.registered));
          this.registered = null;
          this.table[R.REGISTERED] = 0;
        }
        if (!broadcast && level >= 2) this.reply(id, 0, []);
        break;
      case INST.RESET:
        this.resetTable();
        if (!broadcast && level >= 2) this.reply(1, 0, []);
        break;
      case INST.SYNC_WRITE:
        this.syncWrite(params);
        break;
      default:
        if (!broadcast) this.reply(id, ERR.INSTRUCTION, []);
    }
  }

  private syncWrite(params: number[]): void {
    const [address, length] = params;
    if (!length) return;
    for (let i = 2; i + length < params.length; i += length + 1) {
      if (params[i] === this.servoId) this.writeTable(address, params.slice(i + 1, i + 1 + length));
    }
  }

  private resetTable(): void {
    this.table.set(defaultTable(1));
    this.position = 512;
    this.syncPresent();
    this.applyBaud();
  }

  private applyBaud(): void {
    this.uartRx.baud = this.baud;
    this.uartTx.baud = this.baud;
  }

  private writeTable(address: number, data: number[]): void {
    const readOnly = (addr: number) => addr < 3 || (addr >= R.PRESENT_POSITION && addr <= R.TEMPERATURE) || addr === R.MOVING;
    const locked = this.table[R.LOCK] !== 0 && address < 24;
    data.forEach((value, i) => {
      const addr = address + i;
      if (addr < TABLE_SIZE && !readOnly(addr) && !locked) this.table[addr] = value;
    });
    const touches = (addr: number, len = 1) => address < addr + len && address + data.length > addr;
    if (touches(R.BAUD)) this.applyBaud();
    if (touches(R.GOAL_POSITION, 2) || touches(R.MOVING_SPEED, 2)) {
      if (touches(R.GOAL_POSITION, 2)) {
        const lo = word(this.table, R.CW_LIMIT);
        const hi = word(this.table, R.CCW_LIMIT) || 1023;
        this.setWord(R.GOAL_POSITION, clamp(word(this.table, R.GOAL_POSITION), Math.min(lo, hi), hi));
        this.table[R.TORQUE_ENABLE] = 1;
      }
      this.startMoving();
    }
  }

  // --- motion ---

  private startMoving(): void {
    if (this.moveTimer) return;
    this.table[R.MOVING] = 1;
    this.moveTimer = this.sim.schedule(TICK, () => this.moveStep());
  }

  private moveStep(): void {
    this.moveTimer = null;
    const goal = word(this.table, R.GOAL_POSITION);
    const speedReg = word(this.table, R.MOVING_SPEED) & 0x3ff;
    const rate = speedReg === 0 ? MAX_SPEED_UNITS_PER_S : Math.min(MAX_SPEED_UNITS_PER_S, speedReg * SPEED_UNITS_PER_S);
    const step = (rate * TICK) / NS_PER_S;
    const delta = goal - this.position;
    if (!this.powered || this.table[R.TORQUE_ENABLE] === 0 || Math.abs(delta) <= Math.max(step, 0.5)) {
      if (this.powered && this.table[R.TORQUE_ENABLE] !== 0) this.position = goal;
      this.speedNow = 0;
      this.table[R.MOVING] = 0;
      this.syncPresent();
      return;
    }
    this.position += Math.sign(delta) * step;
    this.speedNow = Math.round(rate / SPEED_UNITS_PER_S) | (delta < 0 ? 0x400 : 0);
    this.table[R.MOVING] = 1;
    this.syncPresent();
    this.moveTimer = this.sim.schedule(TICK, () => this.moveStep());
  }

  // --- status reply ---

  private reply(id: number, error: number, params: number[]): void {
    const body = [id, params.length + 2, error, ...params];
    const checksum = (~body.reduce((a, b) => a + b, 0)) & 0xff;
    const bytes = [0xff, 0xff, ...body, checksum];
    const delay = us(this.table[R.RETURN_DELAY] * 2);
    this.sim.schedule(delay, () => {
      let end = 0;
      for (const b of bytes) end = this.uartTx.send(b);
      this.sim.scheduleAt(end, () => {
        if (this.powered) this.rx.drive(LOGIC_HIGH, PULL_UP_RESISTANCE);
      });
    });
  }
}
