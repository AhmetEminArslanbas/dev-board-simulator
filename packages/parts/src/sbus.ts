import { NS_PER_S, Part, PartInputAction, PartState, ScheduledEvent, ms, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

export const SBUS_CHANNELS = 16;
export const SBUS_MIN = 172;
export const SBUS_MID = 992;
export const SBUS_MAX = 1811;

const BAUD = 100_000;
const FRAME_INTERVAL = ms(14);
const LOGIC_HIGH = 3.3;
const TX_RESISTANCE = 100;
const MIN_SUPPLY = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 25-byte SBUS frame: 0x0F, 16 x 11-bit channels (LSB first), flags (ch17, ch18, frame lost, failsafe), 0x00. */
export function sbusFrame(channels: readonly number[], flags: { ch17?: boolean; ch18?: boolean; frameLost?: boolean; failsafe?: boolean } = {}): number[] {
  const frame = new Array<number>(25).fill(0);
  frame[0] = 0x0f;
  let bit = 0;
  for (let ch = 0; ch < SBUS_CHANNELS; ch++) {
    const value = clamp(Math.round(channels[ch] ?? SBUS_MID), 0, 2047);
    for (let b = 0; b < 11; b++, bit++) if ((value >> b) & 1) frame[1 + (bit >> 3)] |= 1 << (bit & 7);
  }
  frame[23] = (flags.ch17 ? 1 : 0) | (flags.ch18 ? 2 : 0) | (flags.frameLost ? 4 : 0) | (flags.failsafe ? 8 : 0);
  return frame;
}

/**
 * Futaba SBUS receiver output (FrSky X8R/R-XSR style): 25-byte frames every 14 ms at 100000 baud, 8 data bits, even
 * parity, 2 stop bits. By default the line is a plain UART (idle high), as after the inverter an AVR RX pin needs; set
 * `inverted` for the raw receiver signal (idle low), e.g. for an ESP32 UART with RX inversion enabled. `parity: false`
 * leaves the parity bit out (8N2), for MCU models whose pin-level UART sampler has no parity support.
 * Inputs: `ch1`..`ch16` (172..1811, centre 992), `ch17`/`ch18` (0/1), `frameLost`, `failsafe` (0/1).
 */
export class SbusReceiver extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly out = this.addPin('SBUS');
  readonly channels: number[] = new Array<number>(SBUS_CHANNELS).fill(SBUS_MID);
  flags = { ch17: false, ch18: false, frameLost: false, failsafe: false };
  frames = 0;
  private timer: ScheduledEvent | null = null;

  constructor(
    id: string,
    readonly inverted = false,
    readonly parity = true,
  ) {
    super(id, 'sbus-receiver');
    watchSupply(this, this.vcc, this.gnd, { name: t('SBUS alıcısı', 'SBUS receiver'), max: Infinity, current: 0.05 });
    this.vcc.onChange(() => this.onSupply());
    this.gnd.onChange(() => this.onSupply());
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.onSupply());
    this.sim.schedule(ms(20), () => {
      if (!this.powered) warnUnpowered(this, t('SBUS alıcısının', 'SBUS receiver'), 'VCC', '5V');
    });
  }

  get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && v >= MIN_SUPPLY && g < 0.8;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined || !key) return;
    const m = /^ch(\d+)$/.exec(key);
    if (m) {
      const n = Number(m[1]);
      if (n >= 1 && n <= SBUS_CHANNELS) this.channels[n - 1] = clamp(Math.round(value), SBUS_MIN, SBUS_MAX);
      else if (n === 17 || n === 18) this.flags[n === 17 ? 'ch17' : 'ch18'] = value > 0;
    } else if (key === 'frameLost' || key === 'failsafe') {
      this.flags[key] = value > 0;
    }
  }

  getState(): PartState {
    return { powered: this.powered, channels: [...this.channels], ...this.flags, frames: this.frames };
  }

  private onSupply(): void {
    if (this.powered && !this.timer) {
      this.driveLine(false);
      this.timer = this.sim.schedule(FRAME_INTERVAL, () => this.sendFrame());
    } else if (!this.powered && this.timer) {
      this.sim.cancel(this.timer);
      this.timer = null;
      this.out.release();
    }
  }

  /** `logicLow` = the UART line is at logic 0 (start bit); the pin level is flipped when the signal is inverted. */
  private driveLine(logicLow: boolean): void {
    const high = this.inverted ? logicLow : !logicLow;
    this.out.drive(high ? LOGIC_HIGH : 0, TX_RESISTANCE);
  }

  private sendFrame(): void {
    this.timer = this.sim.schedule(FRAME_INTERVAL, () => this.sendFrame());
    this.frames++;
    const bitNs = NS_PER_S / BAUD;
    const bits: number[] = [];
    for (const byte of sbusFrame(this.channels, this.flags)) {
      bits.push(0);
      let ones = 0;
      for (let i = 0; i < 8; i++) {
        const b = (byte >> i) & 1;
        ones += b;
        bits.push(b);
      }
      if (this.parity) bits.push(ones & 1);
      bits.push(1, 1);
    }
    const start = this.sim.now;
    let level = 1;
    bits.forEach((b, i) => {
      if (b === level) return;
      level = b;
      this.sim.scheduleAt(start + i * bitNs, () => this.driveLine(b === 0));
    });
  }
}
