import { Part, PartInputAction, PartState, ms, t, us } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';

// 1-Wire timing (DS18B20 datasheet). The reset threshold is below the nominal 480 us because real parts and
// OneWire.h's delayMicroseconds(480) land a few microseconds either side of it.
const RESET_MIN_LOW = us(400);
const PRESENCE_DELAY = us(30);
const PRESENCE_LOW = us(120);
const READ_SLOT_HOLD = us(30);
const WRITE_ONE_MAX_LOW = us(30);
const OUTPUT_RESISTANCE = 50;
const LOW_BELOW = 1.5;
const HIGH_ABOVE = 3;
const PULLUP_CHECK_DELAY = ms(10);

const CMD_READ_ROM = 0x33;
const CMD_MATCH_ROM = 0x55;
const CMD_SKIP_ROM = 0xcc;
const CMD_SEARCH_ROM = 0xf0;
const CMD_ALARM_SEARCH = 0xec;
const CMD_CONVERT_T = 0x44;
const CMD_WRITE_SCRATCHPAD = 0x4e;
const CMD_READ_SCRATCHPAD = 0xbe;
const CMD_COPY_SCRATCHPAD = 0x48;
const CMD_RECALL_E2 = 0xb8;
const CMD_READ_POWER = 0xb4;

const FAMILY_CODE = 0x28;
const POWER_ON_TEMPERATURE_RAW = 0x0550; // 85 C, what a real part returns before its first conversion

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Dallas/Maxim CRC-8 (x^8 + x^5 + x^4 + 1), as used for the ROM code and the scratchpad. */
export function dallasCrc8(bytes: readonly number[]): number {
  let crc = 0;
  for (let byte of bytes) {
    for (let i = 0; i < 8; i++) {
      const mix = (crc ^ byte) & 1;
      crc >>= 1;
      if (mix) crc ^= 0x8c;
      byte >>= 1;
    }
  }
  return crc;
}

/** Stable 48-bit serial per part id, so every sensor on a bus gets its own ROM code. */
function serialFromId(id: string): number[] {
  let a = 0x811c9dc5;
  let b = 0x9e3779b1;
  for (let i = 0; i < id.length; i++) {
    a = Math.imul(a ^ id.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ id.charCodeAt(i), 0x85ebca6b) >>> 0;
    b ^= b >>> 13;
  }
  return [a & 0xff, (a >>> 8) & 0xff, (a >>> 16) & 0xff, a >>> 24, b & 0xff, (b >>> 8) & 0xff];
}

const bitsOf = (bytes: readonly number[]): number[] => bytes.flatMap((byte) => Array.from({ length: 8 }, (_, i) => (byte >> i) & 1));

type Phase = 'idle' | 'rom-cmd' | 'match-rom' | 'search' | 'fn-cmd' | 'write-sp' | 'tx' | 'poll';

/**
 * DS18B20 1-Wire temperature sensor. The part only ever pulls DQ low and releases it (open drain); edges on the
 * shared line drive a bit-level state machine: reset/presence, ROM commands (READ/MATCH/SKIP/SEARCH/ALARM SEARCH)
 * and function commands (CONVERT T, scratchpad read/write, COPY, RECALL, READ POWER). Several sensors on one
 * line see the same wired-AND bus, so ROM search works as on real hardware.
 */
export class Ds18b20 extends Part {
  readonly gnd = this.addPin('GND');
  readonly dq = this.addPin('DQ');
  readonly vcc = this.addPin('VCC');
  readonly rom: number[];
  conversions = 0;
  private readonly scratch = [POWER_ON_TEMPERATURE_RAW & 0xff, POWER_ON_TEMPERATURE_RAW >> 8, 75, 70, 0x7f, 0xff, 0x0c, 0x10];
  private readonly eeprom = [75, 70, 0x7f];
  private phase: Phase = 'idle';
  private lineLow = false;
  private fallAt = 0;
  private ignoreUntil = -1;
  private readSlot = false;
  private rx = 0;
  private rxBits = 0;
  private byteIndex = 0;
  private bitIndex = 0;
  private searchStep = 0;
  private tx: number[] = [];
  private txIndex = 0;
  private txNext: Phase = 'idle';
  private converting = false;
  private alarm = false;

  constructor(
    id: string,
    public temperature = 25,
  ) {
    super(id, 'ds18b20');
    watchSupply(this, this.vcc, this.gnd, { name: 'DS18B20', max: 6, current: 0.001 });
    const family = [FAMILY_CODE, ...serialFromId(id)];
    this.rom = [...family, dallasCrc8(family)];
    this.dq.onChange(() => this.onLine());
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'temperature' && value !== undefined) this.temperature = clamp(value, -55, 125);
  }

  getState(): PartState {
    return { temperature: this.temperature, resolution: this.resolution, converting: this.converting };
  }

  /** The 9 scratchpad bytes as the sensor sends them (CRC appended). */
  scratchpad(): number[] {
    return [...this.scratch, dallasCrc8(this.scratch)];
  }

  protected onAttach(): void {
    this.sim.schedule(PULLUP_CHECK_DELAY, () => this.checkPullup());
  }

  private get resolution(): number {
    return 9 + ((this.scratch[4] >> 5) & 3);
  }

  private get supply(): 'external' | 'parasitic' | 'none' {
    const v = this.vcc.voltage - this.gnd.voltage;
    if (Number.isNaN(v)) return 'none';
    if (v >= 3) return 'external';
    return Math.abs(v) < 0.5 ? 'parasitic' : 'none';
  }

  private romBit(index: number): number {
    return (this.rom[index >> 3] >> (index & 7)) & 1;
  }

  private onLine(): void {
    const v = this.dq.voltage;
    let low = this.lineLow;
    if (Number.isNaN(v)) low = false;
    else if (v < LOW_BELOW) low = true;
    else if (v > HIGH_ABOVE) low = false;
    if (low === this.lineLow) return;
    this.lineLow = low;
    if (this.sim.now <= this.ignoreUntil) return;
    if (low) {
      this.fallAt = this.sim.now;
      this.onFall();
    } else {
      this.onRise(this.sim.now - this.fallAt);
    }
  }

  private onFall(): void {
    if (this.phase === 'tx') {
      const bit = this.tx[this.txIndex++];
      if (this.txIndex >= this.tx.length) this.phase = this.txNext;
      this.sendBit(bit);
    } else if (this.phase === 'poll') {
      this.sendBit(this.converting ? 0 : 1);
    } else if (this.phase === 'search' && this.searchStep < 2) {
      const id = this.romBit(this.bitIndex);
      this.sendBit(this.searchStep === 0 ? id : 1 - id);
      this.searchStep++;
    }
  }

  private onRise(lowFor: number): void {
    if (lowFor >= RESET_MIN_LOW) {
      this.readSlot = false;
      this.onReset();
      return;
    }
    if (this.readSlot) {
      this.readSlot = false;
      return;
    }
    if (this.phase === 'search') this.receiveSearchDirection(lowFor < WRITE_ONE_MAX_LOW ? 1 : 0);
    else if (this.phase === 'match-rom') this.receiveMatchBit(lowFor < WRITE_ONE_MAX_LOW ? 1 : 0);
    else if (this.phase === 'rom-cmd' || this.phase === 'fn-cmd' || this.phase === 'write-sp') {
      this.receiveBit(lowFor < WRITE_ONE_MAX_LOW ? 1 : 0);
    }
  }

  /** Read time slot: a 0 bit is answered by holding the line low; a 1 leaves it to the pull-up. */
  private sendBit(bit: number): void {
    this.readSlot = true;
    if (bit !== 0) return;
    this.dq.drive(0, OUTPUT_RESISTANCE);
    this.sim.schedule(READ_SLOT_HOLD, () => this.releaseLine());
  }

  private releaseLine(): void {
    this.dq.release();
    this.checkPullup();
  }

  private onReset(): void {
    this.rx = 0;
    this.rxBits = 0;
    if (this.supply === 'none') {
      this.phase = 'idle';
      warnUnpowered(this, t("DS18B20'nin", 'DS18B20'));
      return;
    }
    this.phase = 'rom-cmd';
    this.ignoreUntil = this.sim.now + PRESENCE_DELAY + PRESENCE_LOW;
    this.sim.schedule(PRESENCE_DELAY, () => this.dq.drive(0, OUTPUT_RESISTANCE));
    this.sim.schedule(PRESENCE_DELAY + PRESENCE_LOW, () => this.releaseLine());
  }

  private receiveBit(bit: number): void {
    this.rx |= bit << this.rxBits;
    if (++this.rxBits < 8) return;
    const byte = this.rx;
    this.rx = 0;
    this.rxBits = 0;
    if (this.phase === 'rom-cmd') this.romCommand(byte);
    else if (this.phase === 'fn-cmd') this.functionCommand(byte);
    else this.writeScratchByte(byte);
  }

  private receiveMatchBit(bit: number): void {
    if (bit !== this.romBit(this.bitIndex)) {
      this.phase = 'idle';
      return;
    }
    if (++this.bitIndex >= 64) this.phase = 'fn-cmd';
  }

  private receiveSearchDirection(bit: number): void {
    if (bit !== this.romBit(this.bitIndex)) {
      this.phase = 'idle';
      return;
    }
    this.searchStep = 0;
    if (++this.bitIndex >= 64) this.phase = 'idle';
  }

  private startTx(bits: number[], next: Phase): void {
    this.tx = bits;
    this.txIndex = 0;
    this.txNext = next;
    this.phase = 'tx';
  }

  private romCommand(cmd: number): void {
    this.bitIndex = 0;
    this.searchStep = 0;
    switch (cmd) {
      case CMD_READ_ROM:
        this.startTx(bitsOf(this.rom), 'fn-cmd');
        break;
      case CMD_SKIP_ROM:
        this.phase = 'fn-cmd';
        break;
      case CMD_MATCH_ROM:
        this.phase = 'match-rom';
        break;
      case CMD_SEARCH_ROM:
        this.phase = 'search';
        break;
      case CMD_ALARM_SEARCH:
        this.phase = this.alarm ? 'search' : 'idle';
        break;
      default:
        this.phase = 'idle';
    }
  }

  private functionCommand(cmd: number): void {
    this.byteIndex = 0;
    switch (cmd) {
      case CMD_CONVERT_T:
        this.startConversion();
        this.phase = 'poll';
        break;
      case CMD_READ_SCRATCHPAD:
        this.startTx(bitsOf(this.scratchpad()), 'idle');
        break;
      case CMD_WRITE_SCRATCHPAD:
        this.phase = 'write-sp';
        break;
      case CMD_COPY_SCRATCHPAD:
        this.eeprom.splice(0, 3, this.scratch[2], this.scratch[3], this.scratch[4]);
        this.phase = 'idle';
        break;
      case CMD_RECALL_E2:
        this.scratch.splice(2, 3, ...this.eeprom);
        this.phase = 'idle';
        break;
      case CMD_READ_POWER:
        this.startTx([this.supply === 'external' ? 1 : 0], 'idle');
        break;
      default:
        this.phase = 'idle';
    }
  }

  private writeScratchByte(byte: number): void {
    const index = this.byteIndex++;
    if (index === 0) this.scratch[2] = byte;
    else if (index === 1) this.scratch[3] = byte;
    else {
      this.scratch[4] = (byte & 0x60) | 0x1f;
      this.phase = 'idle';
    }
  }

  private startConversion(): void {
    if (this.converting) return;
    this.converting = true;
    // 750 ms at 12 bit, halving per bit of resolution lost.
    this.sim.schedule(ms(750 / 2 ** (12 - this.resolution)), () => this.finishConversion());
  }

  private finishConversion(): void {
    const step = 2 ** (12 - this.resolution);
    const raw = (Math.round((clamp(this.temperature, -55, 125) * 16) / step) * step) & 0xffff;
    this.scratch[0] = raw & 0xff;
    this.scratch[1] = raw >> 8;
    const whole = ((raw << 16) >> 16) >> 4; // alarm compares bits 11..4 only
    const high = (this.scratch[2] << 24) >> 24;
    const low = (this.scratch[3] << 24) >> 24;
    this.alarm = whole >= high || whole <= low;
    this.converting = false;
    this.conversions++;
  }

  private checkPullup(): void {
    if (!this.dq.net || !this.dq.floating || this.dq.net.pins.length < 2) return;
    this.sim.circuit.warn(
      `${this.id}:pullup`,
      t(
        `${this.id}: DS18B20 DQ hattında pull-up yok; hat bırakıldığında boşta kalıyor, 1-Wire haberleşmesi çalışmaz.`,
        `${this.id}: DS18B20 DQ line has no pull-up; the line floats when released, so 1-Wire communication will not work.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          'DQ pini ile VCC (5V) arasına 4.7 kΩ direnç bağla. Hat sensör ve kart tarafından yalnızca LOW sürülür; ' +
            'HIGH seviyesini bu direnç sağlar. Aynı hatta birden çok sensör varsa tek direnç yeter.',
          'Connect a 4.7 kΩ resistor between DQ and VCC (5V). Both the sensor and board only drive the line LOW; ' +
            'this resistor provides the HIGH level. One resistor is enough for multiple sensors on the same bus.',
        ),
      },
    );
  }
}
