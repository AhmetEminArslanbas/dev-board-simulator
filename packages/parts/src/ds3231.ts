import { NS_PER_S, PartInputAction, PartState, Pin, ScheduledEvent, t } from '@sim/core';
import { I2cRegisterDevice } from './i2c-device';

const REG_ALARM1 = 0x07;
const REG_ALARM2 = 0x0b;
const REG_CONTROL = 0x0e;
const REG_STATUS = 0x0f;
const REG_AGING = 0x10;
const REG_TEMP_MSB = 0x11;
const REGISTER_COUNT = 0x13;

const CTRL_INTCN = 0x04;
const CTRL_A2IE = 0x02;
const CTRL_A1IE = 0x01;
const STATUS_A2F = 0x02;
const STATUS_A1F = 0x01;
const STATUS_CLEARABLE = 0x83; // OSF, A2F, A1F can only be cleared by writing 0

const SQW_HZ = [1, 1024, 4096, 8192];
const OUTPUT_RESISTANCE = 100;
const DAY_MS = 86_400_000;

const bcd = (v: number): number => ((Math.floor(v / 10) % 10) << 4) | v % 10;
const unbcd = (b: number): number => (b >> 4) * 10 + (b & 0x0f);

export interface RtcFields {
  year: number;
  month: number;
  date: number;
  hour: number;
  minute: number;
  second: number;
  dow: number;
}

/** Wall-clock milliseconds of the PC's local time, expressed as if it were UTC (the RTC keeps no time zone). */
export const localNowMs = (): number => {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
};

/** Parses "YYYY-MM-DD HH:MM[:SS]" (or with a `T`); undefined when invalid or outside 2000..2199. */
export function parseRtcTime(text: unknown): number | undefined {
  if (typeof text !== 'string') return undefined;
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/.exec(text);
  if (!m) return undefined;
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number);
  if (y < 2000 || y > 2199 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return undefined;
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

/**
 * Maxim DS3231 RTC (I2C 0x68): BCD time/date registers (24 h and 12 h), alarm 1 and alarm 2 with their mask bits,
 * control/status (OSF, INTCN, A1IE/A2IE, A1F/A2F), temperature registers. Time advances with the simulation clock.
 * SQW/INT is open-drain: it is pulled low by an alarm (INTCN=1) or toggles at 1 Hz/1.024/4.096/8.192 kHz (INTCN=0).
 * Not modelled: the 32 kHz output, aging offset effect, EOSC/BBSQW battery behaviour.
 */
export class Ds3231 extends I2cRegisterDevice {
  readonly sqw: Pin;
  private readonly regs = new Uint8Array(REGISTER_COUNT);
  private shadow: Uint8Array = new Uint8Array(7);
  private timeDirty = false;
  private baseMs: number;
  private baseSim = 0;
  private dowAtBase = 1;
  private hour12 = false;
  private tickTimer: ScheduledEvent | null = null;
  private sqwTimer: ScheduledEvent | null = null;
  private sqwHigh = true;

  constructor(
    id: string,
    startMs: number = localNowMs(),
    public temperature = 25,
  ) {
    super(id, 'ds3231', { label: t('DS3231 RTC modülünün', 'DS3231 RTC module'), minSupply: 2.3, maxSupply: 6 });
    this.addPin('32K');
    this.sqw = this.addPin('SQW');
    this.baseMs = startMs;
    this.dowAtBase = new Date(startMs).getUTCDay() + 1;
    this.regs[REG_CONTROL] = 0x1c;
    this.vcc.onChange(() => this.updateOutput());
  }

  i2cAddress(): number {
    return 0x68;
  }

  protected override onAttach(): void {
    this.sim.schedule(0, () => this.updateOutput());
    this.scheduleTick();
  }

  getState(): PartState {
    const f = this.fields(this.currentMs());
    const p = (n: number) => String(n).padStart(2, '0');
    return {
      powered: this.powered,
      time: `${f.year}-${p(f.month)}-${p(f.date)} ${p(f.hour)}:${p(f.minute)}:${p(f.second)}`,
      temperature: this.temperature,
      alarm1: (this.regs[REG_STATUS] & STATUS_A1F) !== 0,
      alarm2: (this.regs[REG_STATUS] & STATUS_A2F) !== 0,
    };
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'temperature' && value !== undefined) this.temperature = Math.min(85, Math.max(-40, value));
  }

  private currentMs(): number {
    return this.baseMs + Math.floor((this.sim.now - this.baseSim) / 1e6);
  }

  private fields(ms: number): RtcFields {
    const d = new Date(ms);
    const days = Math.floor(ms / DAY_MS) - Math.floor(this.baseMs / DAY_MS);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      date: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
      dow: ((((this.dowAtBase - 1 + days) % 7) + 7) % 7) + 1,
    };
  }

  private encodeTime(): Uint8Array {
    const f = this.fields(this.currentMs());
    const century = f.year >= 2100 ? 1 : 0;
    const hour = this.hour12 ? 0x40 | (f.hour >= 12 ? 0x20 : 0) | bcd(f.hour % 12 || 12) : bcd(f.hour);
    return Uint8Array.from([bcd(f.second), bcd(f.minute), hour, f.dow, bcd(f.date), (century << 7) | bcd(f.month), bcd(f.year - 2000 - century * 100)]);
  }

  private decodeHour(byte: number): number {
    if (byte & 0x40) return (unbcd(byte & 0x1f) % 12) + (byte & 0x20 ? 12 : 0);
    return unbcd(byte & 0x3f);
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    this.commitTime();
    this.shadow = this.encodeTime();
  }

  override i2cStop(): void {
    this.commitTime();
  }

  /** Writing the time registers loads them all at once when the transaction ends, like the real device's transfer. */
  private commitTime(): void {
    if (!this.timeDirty) return;
    this.timeDirty = false;
    const s = this.shadow;
    this.hour12 = (s[2] & 0x40) !== 0;
    const year = 2000 + ((s[5] >> 7) & 1) * 100 + unbcd(s[6]);
    this.baseMs = Date.UTC(year, unbcd(s[5] & 0x1f) - 1, unbcd(s[4] & 0x3f), this.decodeHour(s[2]), unbcd(s[1] & 0x7f), unbcd(s[0] & 0x7f));
    this.baseSim = this.sim.now;
    this.dowAtBase = Math.min(7, Math.max(1, s[3] & 7));
    this.scheduleTick();
  }

  protected override nextPointer(reg: number): number {
    return (reg + 1) % REGISTER_COUNT;
  }

  protected readRegister(reg: number): number {
    if (reg < 7) return this.shadow[reg];
    if (reg === REG_TEMP_MSB || reg === REG_TEMP_MSB + 1) {
      const t = Math.floor(this.temperature);
      const quarter = Math.min(3, Math.floor((this.temperature - t) * 4));
      return reg === REG_TEMP_MSB ? t & 0xff : quarter << 6;
    }
    return reg < REGISTER_COUNT ? this.regs[reg] : 0xff;
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg < 7) {
      this.shadow[reg] = value;
      this.timeDirty = true;
    } else if (reg === REG_STATUS) {
      this.regs[reg] = (this.regs[reg] & value & STATUS_CLEARABLE) | (value & 0x08);
      this.updateOutput();
    } else if (reg <= REG_CONTROL || reg === REG_AGING) {
      this.regs[reg] = value;
      if (reg === REG_CONTROL) this.updateOutput();
    }
  }

  private scheduleTick(): void {
    this.sim.cancel(this.tickTimer);
    const elapsed = (this.sim.now - this.baseSim) % NS_PER_S;
    this.tickTimer = this.sim.schedule(NS_PER_S - elapsed, () => this.tick());
  }

  private tick(): void {
    this.scheduleTick();
    const f = this.fields(this.currentMs());
    if (this.matchAlarm(REG_ALARM1, f, true)) this.regs[REG_STATUS] |= STATUS_A1F;
    if (f.second === 0 && this.matchAlarm(REG_ALARM2, f, false)) this.regs[REG_STATUS] |= STATUS_A2F;
    this.updateOutput();
  }

  /** Alarm registers: [seconds,] minutes, hours, day/date; bit 7 of each = "don't care", bit 6 of the last = day-of-week. */
  private matchAlarm(base: number, f: RtcFields, hasSeconds: boolean): boolean {
    const r = this.regs;
    const first = hasSeconds ? base + 1 : base;
    const min = r[first];
    const hour = r[first + 1];
    const day = r[first + 2];
    if (hasSeconds && !(r[base] & 0x80) && unbcd(r[base] & 0x7f) !== f.second) return false;
    if (!(min & 0x80) && unbcd(min & 0x7f) !== f.minute) return false;
    if (!(hour & 0x80) && this.decodeHour(hour & 0x7f) !== f.hour) return false;
    if (!(day & 0x80)) {
      const target = day & 0x40 ? day & 0x0f : unbcd(day & 0x3f);
      if (target !== (day & 0x40 ? f.dow : f.date)) return false;
    }
    return true;
  }

  /** INT/SQW line: alarm interrupt when INTCN=1, square wave otherwise; open-drain so it only pulls low. */
  private updateOutput(): void {
    const ctrl = this.regs[REG_CONTROL];
    this.sim.cancel(this.sqwTimer);
    this.sqwTimer = null;
    if (!this.powered) {
      this.sqw.release();
      return;
    }
    if (ctrl & CTRL_INTCN) {
      const status = this.regs[REG_STATUS];
      const asserted = (status & STATUS_A1F && ctrl & CTRL_A1IE) || (status & STATUS_A2F && ctrl & CTRL_A2IE);
      if (asserted) this.sqw.drive(0, OUTPUT_RESISTANCE);
      else this.sqw.release();
      return;
    }
    const half = 1e9 / (2 * SQW_HZ[(ctrl >> 3) & 3]);
    const toggle = (): void => {
      this.sqwHigh = !this.sqwHigh;
      if (this.sqwHigh) this.sqw.release();
      else this.sqw.drive(0, OUTPUT_RESISTANCE);
      this.sqwTimer = this.sim.schedule(half, toggle);
    };
    this.sqwTimer = this.sim.schedule(half, toggle);
  }
}
