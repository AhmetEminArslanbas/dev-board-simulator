import { Part, PartState, Pin, ms, t } from '@sim/core';
import { warnUnpowered, watchDriverCurrent, watchSupply } from './diagnostics';

const LOGIC_HIGH = 5;
const SOURCE_DROP = 1.4; // L293D: source Darlington + sink saturation
const SINK_DROP = 0.6;
const OUT_RESISTANCE = 1;
const MIN_MOTOR_SUPPLY = 4.5;

/** Latch bit (74HC595 output Q0..Q7) driving each L293D input, per motor 1..4: [A, B] (Adafruit AFMotor numbering). */
export const MOTOR_SHIELD_BITS: readonly (readonly [number, number])[] = [
  [2, 3],
  [1, 4],
  [5, 7],
  [0, 6],
];

/**
 * Adafruit Motor Shield V1 (2 x L293D + 74HC595), wired pin by pin instead of stacked on the board. The AFMotor
 * library shifts the direction bits into the 74HC595 (`DIR_SER` / `DIR_CLK`, latched by `DIR_LATCH`, outputs enabled
 * by `DIR_EN` low) and gives the speed with PWM on `PWM1`..`PWM4` (Uno pins 11, 3, 5, 6). Each motor output pair
 * `M<n>A`/`M<n>B` is an H-bridge fed from `VIN` (external motor supply): FORWARD = A high, B low, BACKWARD = the
 * opposite, RELEASE = both low; the output stage only conducts while the PWM pin is high, so a motor part sees the
 * duty as an average voltage, the same way as with the L298N. Two motors on M1+M2 or M3+M4 can run a stepper.
 */
export class MotorShield extends Part {
  readonly latch = this.addPin('DIR_LATCH');
  readonly clock = this.addPin('DIR_CLK');
  readonly serial = this.addPin('DIR_SER');
  readonly enable = this.addPin('DIR_EN');
  readonly pwm = [1, 2, 3, 4].map((n) => this.addPin(`PWM${n}`));
  readonly vin = this.addPin('VIN');
  readonly gnd = this.addPin('GND');
  readonly outputs = [1, 2, 3, 4].map((n) => [this.addPin(`M${n}A`), this.addPin(`M${n}B`)] as const);
  private shift = 0;
  private latched = 0;
  private clockWasHigh = false;
  private latchWasHigh = false;

  constructor(id: string) {
    super(id, 'motor-shield');
    watchDriverCurrent(this, this.outputs.flat(), 'L293D', 0.6, 1.2);
    watchSupply(this, this.vin, this.gnd, { name: t('motor kalkanı', 'motor shield'), max: 25 });
    this.clock.onChange((p) => {
      if (p.isHigh(LOGIC_HIGH, false) && !this.clockWasHigh) this.shift = ((this.shift << 1) | (this.serial.isHigh(LOGIC_HIGH, false) ? 1 : 0)) & 0xff;
      this.clockWasHigh = p.isHigh(LOGIC_HIGH, false);
    });
    this.latch.onChange((p) => {
      const high = p.isHigh(LOGIC_HIGH, false);
      if (high && !this.latchWasHigh) {
        this.latched = this.shift;
        this.update();
      }
      this.latchWasHigh = high;
    });
    for (const pin of [this.enable, ...this.pwm, this.vin, this.gnd]) pin.onChange(() => this.update());
  }

  protected onAttach(): void {
    this.sim.schedule(ms(10), () => {
      this.update();
      if (this.supply < MIN_MOTOR_SUPPLY)
        warnUnpowered(this, t('Motor kalkanının motor beslemesi', 'Motor shield motor supply'), t('VIN pini', 'VIN pin'), t('5–12 V harici motor kaynağı', '5–12 V external motor supply'));
    });
  }

  private get supply(): number {
    const v = this.vin.voltage - this.gnd.voltage;
    return Number.isNaN(v) ? 0 : v;
  }

  /** Direction latch value (bit n = 74HC595 output Qn). */
  get latchValue(): number {
    return this.latched;
  }

  getState(): PartState {
    return {
      supply: this.supply,
      latch: this.latched,
      enabled: !this.enable.isHigh(LOGIC_HIGH, false),
      pwm: this.pwm.map((p) => p.isHigh(LOGIC_HIGH, false)),
      out: this.outputs.map(([a, b]) => [this.level(a), this.level(b)]),
    };
  }

  private level(pin: Pin): number {
    return Number.isNaN(pin.voltage) ? 0 : Math.round(pin.voltage * 10) / 10;
  }

  private update(): void {
    const ground = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const ready = this.supply >= MIN_MOTOR_SUPPLY;
    const outputsEnabled = !this.enable.isHigh(LOGIC_HIGH, false);
    this.outputs.forEach(([a, b], motor) => {
      const [bitA, bitB] = MOTOR_SHIELD_BITS[motor];
      const on = ready && this.pwm[motor].isHigh(LOGIC_HIGH, false);
      if (!on) {
        a.release();
        b.release();
        return;
      }
      const high = (bit: number) => outputsEnabled && ((this.latched >> bit) & 1) === 1;
      a.drive(ground + (high(bitA) ? this.supply - SOURCE_DROP : SINK_DROP), OUT_RESISTANCE);
      b.drive(ground + (high(bitB) ? this.supply - SOURCE_DROP : SINK_DROP), OUT_RESISTANCE);
    });
  }
}
