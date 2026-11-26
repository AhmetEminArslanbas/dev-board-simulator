import { CircuitElement, Part, PartInputAction, PartState, Pin, Stamper, ms, t } from '@sim/core';
import { supplyPins } from './diagnostics';

const CLOSED_RESISTANCE = 0.01;
const RESISTOR_MAX_POWER = 0.25;

/** Linear resistance between two pins; `resistance = Infinity` means open. */
export class ResistanceElement implements CircuitElement {
  onSolved?: () => void;

  constructor(
    readonly a: Pin,
    readonly b: Pin,
    public resistance: number,
  ) {}

  get pins(): readonly Pin[] {
    return [this.a, this.b];
  }

  stamp(s: Stamper): void {
    if (Number.isFinite(this.resistance)) s.conductance(this.a, this.b, 1 / this.resistance);
  }

  get current(): number {
    if (!Number.isFinite(this.resistance)) return 0;
    const v = this.a.voltage - this.b.voltage;
    return Number.isNaN(v) ? 0 : v / this.resistance;
  }
}

export class Resistor extends Part {
  readonly element: ResistanceElement;

  constructor(id: string, resistance = 220) {
    super(id, 'resistor');
    this.element = this.addElement(new ResistanceElement(this.addPin('1'), this.addPin('2'), resistance));
    this.element.onSolved = () => this.checkPower();
  }

  /** Through-hole resistors in kits are 1/4 W. */
  private checkPower(): void {
    const i = this.element.current;
    const watts = i * i * this.element.resistance;
    if (watts <= RESISTOR_MAX_POWER) return;
    this.sim.circuit.warn(
      `${this.id}:overpower`,
      t(
        `${this.id}: direnç ${watts.toFixed(2)} W harcıyor (¼ W sınırı); ısınıp yanar.`,
        `${this.id}: resistor dissipates ${watts.toFixed(2)} W (¼ W limit); it overheats and burns out.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          'Direnç değeri çok küçük ya da doğrudan 5V–GND arasında. P = V²/R: 5 V için en az 100 Ω gerekir. LED için 220 Ω, pull-up/pull-down için 10 kΩ tipik değerlerdir.',
          'The resistance is too small or wired directly across 5V–GND. P = V²/R: at least 100 Ω is needed for 5 V. Typical values are 220 Ω for LEDs and 10 kΩ for pull-up/pull-down.',
        ),
      },
    );
  }

  get resistance(): number {
    return this.element.resistance;
  }

  setResistance(ohms: number): void {
    this.element.resistance = ohms;
    this.sim.circuit.markElementDirty(this.element);
  }

  getState(): PartState {
    return { resistance: this.resistance, current: this.element.current };
  }
}

export interface PushButtonOptions {
  /** Simulate mechanical contact bounce (several fast transitions for a few ms). */
  bounce?: boolean;
}

/** 4-leg tactile switch: 1.l/1.r and 2.l/2.r are always connected, pressing joins side 1 to side 2. */
export class PushButton extends Part {
  private readonly contact: ResistanceElement;
  private pressedState = false;
  private bounceSeed = 1;
  private readonly bounce: boolean;

  constructor(id: string, options: PushButtonOptions = {}) {
    super(id, 'pushbutton');
    this.bounce = options.bounce ?? true;
    const l1 = this.addPin('1.l');
    const r1 = this.addPin('1.r');
    const l2 = this.addPin('2.l');
    const r2 = this.addPin('2.r');
    this.addElement(new ResistanceElement(l1, r1, CLOSED_RESISTANCE));
    this.addElement(new ResistanceElement(l2, r2, CLOSED_RESISTANCE));
    this.contact = this.addElement(new ResistanceElement(l1, l2, Number.POSITIVE_INFINITY));
  }

  get pressed(): boolean {
    return this.pressedState;
  }

  press(): void {
    this.setPressed(true);
  }

  release(): void {
    this.setPressed(false);
  }

  handleInput(action: PartInputAction): void {
    if (action === 'press') this.press();
    else if (action === 'release') this.release();
  }

  getState(): PartState {
    return { pressed: this.pressedState };
  }

  private setPressed(pressed: boolean): void {
    if (pressed === this.pressedState) return;
    this.pressedState = pressed;
    if (!this.bounce) {
      this.setContact(pressed);
      return;
    }
    // Contact chatters for ~0.5-3 ms before settling, as real tactile switches do.
    const transitions = 2 + (this.random() * 4) | 0;
    let t = 0;
    for (let k = 0; k < transitions; k++) {
      const closed = k % 2 === 0 ? pressed : !pressed;
      this.sim.schedule(t, () => this.setContact(closed));
      t += ms(0.1 + this.random() * 0.6);
    }
    this.sim.schedule(t, () => this.setContact(this.pressedState));
  }

  private setContact(closed: boolean): void {
    const r = closed ? CLOSED_RESISTANCE : Number.POSITIVE_INFINITY;
    if (this.contact.resistance === r) return;
    this.contact.resistance = r;
    this.sim.circuit.markElementDirty(this.contact);
  }

  private random(): number {
    // xorshift: deterministic so simulations are reproducible
    let x = this.bounceSeed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.bounceSeed = x >>> 0 || 1;
    return this.bounceSeed / 0xffffffff;
  }
}

/** Rotary potentiometer: pins GND, SIG (wiper), VCC. */
export class Potentiometer extends Part {
  private readonly upper: ResistanceElement;
  private readonly lower: ResistanceElement;
  private position: number;

  constructor(
    id: string,
    readonly totalResistance = 10_000,
    initial = 0.5,
  ) {
    super(id, 'potentiometer');
    const gnd = this.addPin('GND');
    const sig = this.addPin('SIG');
    const vcc = this.addPin('VCC');
    this.position = initial;
    this.upper = this.addElement(new ResistanceElement(vcc, sig, 1));
    this.lower = this.addElement(new ResistanceElement(sig, gnd, 1));
    this.applyPosition();
  }

  get value(): number {
    return this.position;
  }

  /** 0 = wiper at GND, 1 = wiper at VCC. */
  setValue(value: number): void {
    this.position = Math.min(1, Math.max(0, value));
    this.applyPosition();
    this.sim.circuit.markElementDirty(this.upper);
  }

  handleInput(action: PartInputAction, value?: number): void {
    if (action === 'value' && value !== undefined) this.setValue(value);
  }

  getState(): PartState {
    return { value: this.position };
  }

  private applyPosition(): void {
    // Wiper contact resistance keeps both halves finite at the end stops.
    this.upper.resistance = this.totalResistance * (1 - this.position) + 0.5;
    this.lower.resistance = this.totalResistance * this.position + 0.5;
  }
}

/** Battery packs deliver a few amps at most; above this the pack is effectively shorted. */
const BATTERY_SHORT_AMPS = 3;
const BATTERY_RESISTANCE = 0.1;

/**
 * Floating supply (battery pack / bench supply): `+` sits `voltage` volts above `-`, wherever `-` is.
 * Modelled as a Norton source between its own terminals, so a single connected terminal carries no current
 * (like a real battery with one lead attached) instead of shorting against the board's ground.
 */
export class Battery extends Part {
  readonly plus = this.addPin('+');
  readonly minus = this.addPin('-');
  private readonly source: CircuitElement & { onSolved(): void };

  constructor(
    id: string,
    public voltage = 12,
  ) {
    super(id, 'battery');
    supplyPins.add(this.plus);
    supplyPins.add(this.minus);
    const self = this;
    this.source = this.addElement({
      pins: [this.minus, this.plus],
      reference: this.minus,
      stamp(s: Stamper) {
        s.conductance(self.minus, self.plus, 1 / BATTERY_RESISTANCE);
        s.current(self.minus, self.plus, self.voltage / BATTERY_RESISTANCE);
      },
      onSolved: () => this.checkShort(),
    });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined || key !== 'voltage') return;
    this.voltage = Math.min(48, Math.max(0, value));
    this.sim.circuit.markElementDirty(this.source);
  }

  /** Amps delivered out of `+` (0 while the pack floats). */
  get current(): number {
    const v = this.plus.voltage - this.minus.voltage;
    return Number.isNaN(v) ? 0 : (this.voltage - v) / BATTERY_RESISTANCE;
  }

  getState(): PartState {
    return { voltage: this.voltage, current: this.current };
  }

  private checkShort(): void {
    const amps = Math.abs(this.current);
    if (amps <= BATTERY_SHORT_AMPS) return;
    this.sim.circuit.warn(
      `${this.id}:short`,
      t(
        `${this.id}: pil kısa devre, ${amps.toFixed(1)} A çekiliyor; pil ısınır, kablolar erir.`,
        `${this.id}: battery short circuit, drawing ${amps.toFixed(1)} A; battery overheats and wires melt.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          "+ ve − uçları arasında yük olmadan doğrudan bağlantı var (ya da + ucu kartın GND'sine, − ucu bir besleme hattına bağlı). Uçlar arasına bir yük (motor sürücü, direnç+LED) koy.",
          'There is a direct connection between + and − without a load (or + is connected to board GND and − to a supply rail). Place a load (motor driver, resistor+LED) between the terminals.',
        ),
      },
    );
  }
}
