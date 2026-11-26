import { Part, PartInputAction, PartState, Pin, ScheduledEvent, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

export const QTR_SENSORS = 8;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const SUPPLY_MIN = 3.3;
const LINE_RESISTANCE = 1_000_000; // weak enough that the MCU's output stage always wins while it drives the line
const CAP_LEVEL = 4; // below the 5 V an MCU drives, above every logic threshold: lets the part see the MCU let go
const MCU_DRIVEN = 4.5;
const DISCHARGE_MIN = us(60);
const DISCHARGE_SPAN = us(2400);
const DISCHARGE_DARK = us(20_000); // emitters off: only ambient light, far slower than the 2.5 ms library timeout
const ANALOG_RESISTANCE = 1_000;

const initialReflectance = (): number[] => Array.from({ length: QTR_SENSORS }, () => 1);

abstract class QtrArray extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly ledOn = this.addPin('LEDON');
  readonly sensors: Pin[] = [];
  reflectance: number[] = initialReflectance();

  protected constructor(id: string, type: string) {
    super(id, type);
    for (let i = 1; i <= QTR_SENSORS; i++) this.sensors.push(this.addPin(String(i)));
    this.vcc.onChange(() => this.onSupply());
    this.gnd.onChange(() => this.onSupply());
    this.ledOn.onChange(() => this.onEmitter());
    watchSupply(this, this.vcc, this.gnd, { name: t('QTR dizisi', 'QTR array'), max: Infinity, current: 0.1 });
  }

  protected abstract onSupply(): void;
  protected abstract onEmitter(): void;

  protected get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && v >= SUPPLY_MIN && g < 0.8;
  }

  /** The emitter LEDs are on unless LEDON is pulled low (the board has a pull-up). */
  protected get emittersOn(): boolean {
    const v = this.ledOn.voltage;
    return Number.isNaN(v) || v > 1.5;
  }

  /** Reflectance of sensor `index` as the receiver sees it: 1 = white surface, 0 = black line. */
  protected effective(index: number): number {
    return this.emittersOn ? this.reflectance[index] : 0;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    const m = /^r([1-8])$/.exec(key ?? '');
    if (m) {
      this.reflectance[Number(m[1]) - 1] = clamp(value, 0, 1);
      this.onReflectanceChange();
    }
  }

  protected onReflectanceChange(): void {}

  getState(): PartState {
    return { powered: this.powered, reflectance: [...this.reflectance], emitters: this.emittersOn };
  }

  protected protectUnpowered(): void {
    this.sim.schedule(us(2000), () => {
      if (!this.powered) warnUnpowered(this, t('QTR sensör dizisinin', 'QTR sensor array'), 'VCC', '5V');
    });
  }
}

/**
 * Pololu QTR-8RC reflectance array. Each sensor pin is an RC line: the MCU drives it high to charge the capacitor, then
 * makes it an input; the line reads high until the phototransistor has discharged it, which takes longer over a dark
 * surface (about 60 us over white up to 2.5 ms over black, `r1`..`r8` reflectance 0 = black .. 1 = white). LEDON low
 * switches the emitters off (readings go to the maximum). Matches QTRSensors (QTRType::RC).
 */
export class Qtr8Rc extends QtrArray {
  private readonly charged: boolean[] = Array(QTR_SENSORS).fill(false);
  private readonly timers: (ScheduledEvent | null)[] = Array(QTR_SENSORS).fill(null);

  constructor(id: string) {
    super(id, 'qtr-8rc');
    this.sensors.forEach((pin, i) => pin.onChange(() => this.onLine(i)));
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.onSupply());
    this.protectUnpowered();
  }

  protected onSupply(): void {
    this.sensors.forEach((pin, i) => {
      this.sim.cancel(this.timers[i]);
      this.timers[i] = null;
      this.charged[i] = false;
      if (this.powered) pin.drive(0, LINE_RESISTANCE);
      else pin.release();
    });
  }

  protected onEmitter(): void {}

  private dischargeTime(i: number): number {
    if (!this.emittersOn) return DISCHARGE_DARK;
    return DISCHARGE_MIN + (1 - this.reflectance[i]) * DISCHARGE_SPAN;
  }

  private onLine(i: number): void {
    if (!this.powered) return;
    const pin = this.sensors[i];
    const v = pin.voltage;
    if (Number.isNaN(v)) return;
    if (v >= MCU_DRIVEN) {
      // The MCU drives the line high: the capacitor charges and any running discharge is void.
      this.sim.cancel(this.timers[i]);
      this.timers[i] = null;
      this.charged[i] = true;
      pin.drive(CAP_LEVEL, LINE_RESISTANCE);
    } else if (v < 0.5) {
      this.sim.cancel(this.timers[i]);
      this.timers[i] = null;
      this.charged[i] = false;
      pin.drive(0, LINE_RESISTANCE);
    } else if (this.charged[i] && !this.timers[i]) {
      // The line fell back to the capacitor's own level: the MCU let go, the discharge starts now.
      this.timers[i] = this.sim.schedule(this.dischargeTime(i), () => {
        this.timers[i] = null;
        this.charged[i] = false;
        pin.drive(0, LINE_RESISTANCE);
      });
    }
  }
}

/** Pololu QTR-8A reflectance array: each pin outputs a voltage that rises as the surface gets darker (QTRType::Analog). */
export class Qtr8A extends QtrArray {
  constructor(id: string) {
    super(id, 'qtr-8a');
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.update());
    this.protectUnpowered();
  }

  protected onSupply(): void {
    this.update();
  }

  protected onEmitter(): void {
    this.update();
  }

  protected override onReflectanceChange(): void {
    this.update();
  }

  private update(): void {
    if (!this.powered) {
      this.sensors.forEach((pin) => pin.release());
      return;
    }
    const ground = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const vcc = this.vcc.voltage - ground;
    this.sensors.forEach((pin, i) => pin.drive(ground + vcc * 0.95 * (1 - this.effective(i)), ANALOG_RESISTANCE));
  }
}
