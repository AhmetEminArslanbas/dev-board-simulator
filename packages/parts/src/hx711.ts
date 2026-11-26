import { Part, PartInputAction, PartState, ScheduledEvent, ms, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

const DATA_BITS = 24;
const POWER_DOWN_AFTER = us(60);
const OUTPUT_RESISTANCE = 100;
/** Raw count of an unloaded cell at gain 128 (a bridge never reads exactly 0, so tare() has something to do). */
const ZERO_OFFSET = 52_000;
const GAIN_BY_PULSES: Record<number, number> = { 25: 128, 26: 32, 27: 64 };
const MIN_SUPPLY = 2.6;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * HX711 24-bit load-cell amplifier with its load cell folded into the part (live `weight` in grams, `scale` counts per
 * gram). Protocol: DT low = data ready (10 or 80 SPS); 24 SCK pulses shift the two's-complement result out MSB first,
 * 1..3 extra pulses select A128/B32/A64 for the next conversion; SCK high for more than 60 us powers the chip down.
 * Channel B reads the same bridge as channel A here (scaled by the gain).
 */
export class Hx711 extends Part {
  readonly vcc = this.addPin('VCC');
  readonly dout = this.addPin('DT');
  readonly sck = this.addPin('SCK');
  readonly gnd = this.addPin('GND');
  private ready = false;
  private poweredDown = false;
  private sckHigh = false;
  private pulses = 0;
  private data = 0;
  private gain = 128;
  private readyTimer: ScheduledEvent | null = null;
  private downTimer: ScheduledEvent | null = null;
  conversions = 0;

  constructor(
    id: string,
    public weight = 0,
    public scale = 420,
    readonly rate: 10 | 80 = 10,
  ) {
    super(id, 'hx711');
    this.sck.onChange(() => this.onSck());
    this.vcc.onChange(() => this.onSupply());
    watchSupply(this, this.vcc, this.gnd, { name: 'HX711', max: 5.5, current: 0.0015 });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'weight' && value !== undefined) this.weight = clamp(value, -5000, 50_000);
  }

  getState(): PartState {
    return { weight: this.weight, ready: this.ready, gain: this.gain };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.onSupply());
  }

  private get powered(): boolean {
    const v = this.vcc.voltage - this.gnd.voltage;
    return hasSource(this.vcc) && !Number.isNaN(v) && v >= MIN_SUPPLY;
  }

  private get period(): number {
    return ms(1000 / this.rate);
  }

  /** Output stage settling after power-up: 400 ms at 10 SPS, 50 ms at 80 SPS. */
  private get settle(): number {
    return ms(this.rate === 10 ? 400 : 50);
  }

  private highLevel(): number {
    return this.vcc.voltage || 5;
  }

  private onSupply(): void {
    if (!this.powered) {
      this.stop();
      this.dout.release();
    } else if (!this.readyTimer && !this.ready && !this.poweredDown) {
      this.dout.drive(this.highLevel(), OUTPUT_RESISTANCE);
      this.scheduleReady(this.settle);
    }
  }

  private stop(): void {
    this.sim.cancel(this.readyTimer);
    this.sim.cancel(this.downTimer);
    this.readyTimer = null;
    this.downTimer = null;
    this.ready = false;
    this.pulses = 0;
  }

  private scheduleReady(delay: number): void {
    this.sim.cancel(this.readyTimer);
    this.readyTimer = this.sim.schedule(delay, () => {
      this.readyTimer = null;
      this.data = this.convert();
      this.conversions++;
      this.pulses = 0;
      this.ready = true;
      this.dout.drive(0, OUTPUT_RESISTANCE);
    });
  }

  private convert(): number {
    const counts = Math.round((ZERO_OFFSET + this.weight * this.scale) * (this.gain / 128));
    return clamp(counts, -0x800000, 0x7fffff) & 0xffffff;
  }

  private onSck(): void {
    const high = this.sck.isHigh(this.vcc.voltage || 5, false);
    if (high === this.sckHigh) return;
    this.sckHigh = high;
    if (high) this.onRise();
    else this.onFall();
  }

  private onRise(): void {
    if (!this.powered) {
      warnUnpowered(this, "HX711'in", 'VCC', '5V');
      return;
    }
    this.downTimer = this.sim.schedule(POWER_DOWN_AFTER, () => this.powerDown());
    if (!this.ready && this.pulses === 0) return;
    if (this.pulses >= 27) return;
    this.pulses++;
    if (this.pulses <= DATA_BITS) {
      const bit = (this.data >> (DATA_BITS - this.pulses)) & 1;
      this.dout.drive(bit ? this.highLevel() : 0, OUTPUT_RESISTANCE);
    } else {
      this.gain = GAIN_BY_PULSES[this.pulses];
    }
  }

  private onFall(): void {
    this.sim.cancel(this.downTimer);
    this.downTimer = null;
    if (this.poweredDown) {
      this.poweredDown = false;
      this.gain = 128;
      this.dout.drive(this.highLevel(), OUTPUT_RESISTANCE);
      this.scheduleReady(this.settle);
      return;
    }
    if (this.ready && this.pulses > DATA_BITS) {
      this.ready = false;
      this.dout.drive(this.highLevel(), OUTPUT_RESISTANCE);
      this.scheduleReady(this.period);
    }
  }

  private powerDown(): void {
    this.downTimer = null;
    this.poweredDown = true;
    this.stop();
    this.dout.drive(this.highLevel(), OUTPUT_RESISTANCE);
  }
}
