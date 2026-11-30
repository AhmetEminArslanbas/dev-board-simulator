import { CircuitElement, Part, PartState, Pin, Stamper, t } from '@sim/core';
import { warnLedReverse } from './diagnostics';

export type LedColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'white';

/** Typical forward voltage at ~10 mA for 5 mm indicator LEDs. */
const FORWARD_VOLTAGE: Record<LedColor, number> = {
  red: 1.8,
  orange: 1.9,
  yellow: 2.0,
  green: 2.1,
  blue: 3.0,
  white: 3.0,
};

const SERIES_RESISTANCE = 10;
const NOMINAL_CURRENT = 0.02;
const WARN_CURRENT = 0.03;
const BURN_CURRENT = 0.1;
const OFF_CONDUCTANCE = 1e-10;
const resistorHint = () =>
  t(
    'LED ile seri direnç kullan: R = (5 V − Vf) / 0,015 A ≈ 220 Ω (kırmızı), 3 V LED\'lerde ≈ 150 Ω. ' +
      'Direnç LED\'in hangi bacağında olursa olsun çalışır.',
    'Use a current-limiting resistor in series with the LED: R = (5 V − Vf) / 0.015 A ≈ 220 Ω (red), ≈ 150 Ω for 3 V LEDs. ' +
      'The resistor works on either leg of the LED.',
  );

/** Piecewise-linear diode: off (open) or Vf + series resistance. */
export class DiodeElement implements CircuitElement {
  conducting = false;
  burned = false;
  onSolved?: () => void;

  constructor(
    readonly anode: Pin,
    readonly cathode: Pin,
    readonly forwardVoltage: number,
    readonly seriesResistance: number,
  ) {}

  get pins(): readonly Pin[] {
    return [this.anode, this.cathode];
  }

  get current(): number {
    if (!this.conducting || this.burned) return 0;
    const vd = this.anode.voltage - this.cathode.voltage;
    if (Number.isNaN(vd)) return 0;
    return Math.max(0, (vd - this.forwardVoltage) / this.seriesResistance);
  }

  stamp(s: Stamper): void {
    if (this.burned) return;
    if (!this.conducting) {
      s.conductance(this.anode, this.cathode, OFF_CONDUCTANCE);
      return;
    }
    const g = 1 / this.seriesResistance;
    s.conductance(this.anode, this.cathode, g);
    // i = g * (Va - Vc - Vf): the -g*Vf part is a constant current flowing cathode -> anode.
    s.current(this.cathode, this.anode, g * this.forwardVoltage);
  }

  updateNonlinear(): boolean {
    if (this.burned) return false;
    const vd = this.anode.voltage - this.cathode.voltage;
    const shouldConduct = !Number.isNaN(vd) && vd > this.forwardVoltage;
    if (shouldConduct === this.conducting) return false;
    this.conducting = shouldConduct;
    return true;
  }
}

export class Led extends Part {
  readonly diode: DiodeElement;
  private lastCurrent = 0;
  private lastChange = 0;
  private windowStart = 0;
  private chargeInWindow = 0;

  constructor(
    id: string,
    readonly color: LedColor = 'red',
  ) {
    super(id, 'led');
    const anode = this.addPin('A');
    const cathode = this.addPin('C');
    this.diode = this.addElement(new DiodeElement(anode, cathode, FORWARD_VOLTAGE[color], SERIES_RESISTANCE));
    this.diode.onSolved = () => this.onCurrentChange();
    // Wires are connected after attach, so check on the first event.
    this.whenAttached(() => this.sim.schedule(0, () => this.checkOpenLeg()));
  }

  /** One leg wired, the other dangling: the circuit can never close. A fully unwired LED is just unused. */
  private checkOpenLeg(): void {
    const { anode, cathode } = this.diode;
    const alone = (p: typeof anode) => !p.net || p.net.pins.length < 2;
    const open = alone(anode) ? anode : alone(cathode) ? cathode : undefined;
    if (!open || (alone(anode) && alone(cathode))) return;
    const isCathode = open === cathode;
    this.sim.circuit.warn(
      `${this.id}:open`,
      t(
        `${this.id}: LED'in ${isCathode ? 'C (katot)' : 'A (anot)'} ucu hiçbir yere bağlı değil, devre tamamlanmıyor; LED yanmaz.`,
        `${this.id}: the LED's ${isCathode ? 'C (cathode)' : 'A (anode)'} leg is not connected, so the circuit is open and the LED cannot light.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: isCathode
          ? t('Kısa bacağı (C, katot) GND\'ye bağla.', 'Connect the short leg (C, cathode) to GND.')
          : t('Uzun bacağı (A, anot) dirençle bir pine ya da 5V\'a bağla.', 'Connect the long leg (A, anode) to a pin or 5V through a resistor.'),
      },
    );
  }

  get current(): number {
    return this.diode.current;
  }

  get burned(): boolean {
    return this.diode.burned;
  }

  /** Average brightness (0..1) since the previous call — captures PWM dimming. */
  getState(): PartState {
    const now = this.sim.now;
    const charge = this.chargeInWindow + this.lastCurrent * (now - this.lastChange);
    const span = now - this.windowStart;
    const avgCurrent = span > 0 ? charge / span : this.lastCurrent;
    this.windowStart = now;
    this.lastChange = now;
    this.chargeInWindow = 0;
    return {
      color: this.color,
      brightness: Math.min(1, avgCurrent / NOMINAL_CURRENT),
      current: this.lastCurrent,
      burned: this.burned,
    };
  }

  private onCurrentChange(): void {
    const now = this.sim.now;
    const current = this.diode.current;
    this.chargeInWindow += this.lastCurrent * (now - this.lastChange);
    this.lastChange = now;
    this.lastCurrent = current;
    if (current > BURN_CURRENT) {
      this.diode.burned = true;
      this.diode.conducting = false;
      this.lastCurrent = 0;
      this.sim.circuit.warn(
        `${this.id}:burned`,
        t(`${this.id}: LED yandı (${(current * 1000).toFixed(0)} mA).`, `${this.id}: LED burned out (${(current * 1000).toFixed(0)} mA).`),
        'error',
        {
          partId: this.id,
          hint: `${resistorHint()} ${t("Yanan LED'i silip yenisini koy (Durdur → seç → Del).", 'Delete the burned LED and place a new one (Stop → select → Del).')}`,
        },
      );
      this.sim.circuit.markElementDirty(this.diode);
    } else if (current > WARN_CURRENT) {
      this.sim.circuit.warn(
        `${this.id}:overcurrent`,
        t(
          `${this.id}: LED akımı ${(current * 1000).toFixed(0)} mA (önerilen ≤20 mA), uzun sürede bozulur.`,
          `${this.id}: LED current is ${(current * 1000).toFixed(0)} mA (≤20 mA recommended) and will degrade over time.`,
        ),
        'warning',
        { partId: this.id, hint: resistorHint() },
      );
    }
    const reverse = this.diode.cathode.voltage - this.diode.anode.voltage;
    warnLedReverse(this, this.id, this.id, reverse);
    if (reverse > 2) {
      this.sim.circuit.warn(
        `${this.id}:reversed`,
        t(
          `${this.id}: LED ters yönde ${reverse.toFixed(1)} V görüyor; ters bağlanmış olabilir.`,
          `${this.id}: LED sees ${reverse.toFixed(1)} V in reverse; it may be wired backwards.`,
        ),
        'info',
        {
          partId: this.id,
          hint: t(
            'Uzun bacak (anot, A) pin/5V tarafına, kısa bacak (katot, C, düz kenar) GND tarafına gelmeli. LED tek yönde iletir.',
            'The long leg (anode, A) must go to the pin/5V side, and the short leg (cathode, C, flat edge) to GND. An LED conducts in one direction only.',
          ),
        },
      );
    }
  }
}
