import { Part, PartInputAction, PartState, Pin, ms, seconds, t } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const POWER_CHECK_DELAY = ms(10);
const MIN_SUPPLY = 3;
const OUTPUT_RESISTANCE = 1_000;
const WARMUP_STEP = ms(100);

interface AnalogModuleSpec {
  type: string;
  /** Turkish name used in diagnostics, e.g. "MQ-2 gaz sensörünün". */
  name: string;
  analogPin: string;
  digitalPin: string;
  /** Live property key. */
  liveKey: string;
  liveMax: number;
  /** Property value -> AO as a fraction of VCC. */
  toRatio(value: number): number;
  /** DO level when AO is above the trimpot threshold: the LM393 output is HIGH (`true`) or LOW. */
  doHighWhenAbove: boolean;
  /** Seconds after power-on during which AO is unstable (heater of MOX sensors). */
  warmupSeconds: number;
}

/**
 * Generic breakout with an analog output (AO) and an LM393 comparator output (DO). The sensor element, the load resistor
 * and the op-amp are folded into one source: AO is driven at `ratio * VCC` through 1 kΩ. The trimpot threshold is a fraction of VCC.
 */
export abstract class AnalogModule extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly analog: Pin;
  readonly digital: Pin;
  private lastRatio = 0;
  private poweredAt: number | null = null;
  private noiseSeed = 0x9e3779b9;
  private warmupTimer = false;

  protected constructor(
    id: string,
    private readonly spec: AnalogModuleSpec,
    public value: number,
    public threshold: number,
  ) {
    super(id, spec.type);
    this.analog = this.addPin(spec.analogPin);
    this.digital = this.addPin(spec.digitalPin);
    watchSupply(this, this.vcc, this.gnd, { name: t('analog sensör modülü', 'analog sensor module'), max: 6, current: 0.004 });
    this.vcc.onChange(() => this.onSupplyChange());
  }

  get powered(): boolean {
    const v = this.vcc.voltage - this.gnd.voltage;
    return !Number.isNaN(v) && v >= MIN_SUPPLY;
  }

  get warmingUp(): boolean {
    return this.powered && this.warmupRemaining() > 0;
  }

  /** AO as a fraction of VCC, including the warm-up transient. */
  get analogRatio(): number {
    const base = clamp(this.spec.toRatio(this.value), 0, 1);
    const left = this.warmupRemaining();
    if (left <= 0) return base;
    // Cold heater: reads high, settles toward the real value, and jitters while it does.
    const fraction = left / this.spec.warmupSeconds;
    return clamp(base + 0.4 * fraction * (1 - base) + (this.random() - 0.5) * 0.3 * fraction, 0, 1);
  }

  get digitalHigh(): boolean {
    const above = this.lastRatio > this.threshold;
    return above === this.spec.doHighWhenAbove;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === this.spec.liveKey) this.value = clamp(value, 0, this.spec.liveMax);
    else if (key === 'threshold') this.threshold = clamp(value, 0, 1);
    else return;
    this.updateOutput();
  }

  getState(): PartState {
    return {
      [this.spec.liveKey]: this.value,
      threshold: this.threshold,
      powered: this.powered,
      warmingUp: this.warmingUp,
      doHigh: this.powered && this.digitalHigh,
    };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.onSupplyChange());
    this.sim.schedule(POWER_CHECK_DELAY, () => {
      if (!this.powered) warnUnpowered(this, this.spec.name);
    });
  }

  private warmupRemaining(): number {
    if (this.poweredAt === null || this.spec.warmupSeconds <= 0) return 0;
    return Math.max(0, this.spec.warmupSeconds - (this.sim.now - this.poweredAt) / seconds(1));
  }

  private onSupplyChange(): void {
    if (this.powered && this.poweredAt === null) this.poweredAt = this.sim.now;
    else if (!this.powered) this.poweredAt = null;
    this.updateOutput();
    this.scheduleWarmupTick();
  }

  private scheduleWarmupTick(): void {
    if (this.warmupTimer || !this.warmingUp) return;
    this.warmupTimer = true;
    this.sim.schedule(WARMUP_STEP, () => {
      this.warmupTimer = false;
      this.updateOutput();
      this.scheduleWarmupTick();
    });
  }

  private updateOutput(): void {
    if (!this.powered) {
      this.analog.release();
      this.digital.release();
      return;
    }
    const vcc = this.vcc.voltage;
    this.lastRatio = this.analogRatio;
    this.analog.drive(this.lastRatio * vcc, OUTPUT_RESISTANCE);
    this.digital.drive(this.digitalHigh ? vcc : 0, OUTPUT_RESISTANCE);
  }

  private random(): number {
    let x = this.noiseSeed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x >>> 0 || 1;
    return this.noiseSeed / 0xffffffff;
  }
}

/** Clean air ≈ 0.12 VCC (≈120 counts); 200..10000 ppm maps logarithmically up to ≈0.95 VCC. */
const gasRatio = (ppm: number): number => 0.12 + 0.83 * clamp(Math.log10(Math.max(ppm, 200) / 200) / Math.log10(50), 0, 1);

/**
 * MQ-2 gas module (AOUT, DOUT, GND, VCC). AO rises with gas concentration; the LM393 pulls DOUT LOW when the gas level is
 * above the trimpot threshold (its LED lights), HIGH otherwise. The heater needs ~20 s: AO starts high and noisy.
 */
export class GasSensor extends AnalogModule {
  constructor(id: string, ppm = 200, threshold = 0.5) {
    super(
      id,
      {
        type: 'gas-sensor',
        name: t('MQ-2 gaz sensörünün', 'MQ-2 gas sensor'),
        analogPin: 'AOUT',
        digitalPin: 'DOUT',
        liveKey: 'ppm',
        liveMax: 10_000,
        toRatio: gasRatio,
        doHighWhenAbove: false,
        warmupSeconds: 20,
      },
      ppm,
      threshold,
    );
  }
}

/** Resistive probe: AO is high when dry (≈0.98 VCC) and falls as the soil gets wet (≈0.3 VCC in water); DO is HIGH when dry. */
export class SoilMoistureSensor extends AnalogModule {
  constructor(id: string, moisture = 30, threshold = 0.6) {
    super(
      id,
      {
        type: 'soil-moisture',
        name: t('toprak nemi modülünün', 'soil moisture module'),
        analogPin: 'AO',
        digitalPin: 'DO',
        liveKey: 'moisture',
        liveMax: 100,
        toRatio: (m) => 0.98 - 0.68 * (m / 100),
        doHighWhenAbove: true,
        warmupSeconds: 0,
      },
      moisture,
      threshold,
    );
  }
}

/** FC-37/YL-83 rain plate: dry plate AO ≈ 0.98 VCC, fully wet ≈ 0.28 VCC; DO is HIGH when dry, LOW when wet (LED on). */
export class RainSensor extends AnalogModule {
  constructor(id: string, wetness = 0, threshold = 0.6) {
    super(
      id,
      {
        type: 'rain-sensor',
        name: t('yağmur sensörünün', 'rain sensor'),
        analogPin: 'AO',
        digitalPin: 'DO',
        liveKey: 'wetness',
        liveMax: 100,
        toRatio: (w) => 0.98 - 0.7 * (w / 100),
        doHighWhenAbove: true,
        warmupSeconds: 0,
      },
      wetness,
      threshold,
    );
  }
}

/**
 * KY-038-style sound module (AOUT, DOUT): no waveform, only the average sound level (0..100 %). AO rests near 0.3 VCC
 * and rises to ≈0.9 VCC at full level; DOUT goes HIGH (LED on) while the level is above the trimpot threshold.
 * Some boards invert DO; this one follows the KY-038 convention.
 */
export class SoundSensor extends AnalogModule {
  constructor(id: string, level = 10, threshold = 0.5) {
    super(
      id,
      {
        type: 'sound-sensor',
        name: t('ses sensörünün', 'sound sensor'),
        analogPin: 'AOUT',
        digitalPin: 'DOUT',
        liveKey: 'level',
        liveMax: 100,
        toRatio: (l) => 0.3 + 0.6 * (l / 100),
        doHighWhenAbove: true,
        warmupSeconds: 0,
      },
      level,
      threshold,
    );
  }
}
