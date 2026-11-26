import { Part, PartState, t } from '@sim/core';
import { warnLedReverse } from './diagnostics';
import { DiodeElement, LedColor } from './led';

const SEGMENTS = 10;
const SERIES_RESISTANCE = 10;
const NOMINAL_CURRENT = 0.02;
const WARN_CURRENT = 0.03;
const BURN_CURRENT = 0.1;
const FORWARD_VOLTAGE: Record<LedColor, number> = { red: 1.8, orange: 1.9, yellow: 2.0, green: 2.1, blue: 3.0, white: 3.0 };
const hint = () =>
  t(
    'Her segment ayrı bir LED gibidir: her segmentin pinine (ya da ortak katot/anot hattına tek tek) 220 Ω seri direnç koy; R = (5 V − Vf) / 0,015 A.',
    'Each segment is a separate LED: place a 220 Ω current-limiting resistor on each segment pin (or individually on the cathode/anode line); R = (5 V − Vf) / 0.015 A.',
  );

interface Segment {
  diode: DiodeElement;
  lastCurrent: number;
  lastChange: number;
  windowStart: number;
  charge: number;
}

/**
 * 10-segment LED bar graph: segment n has anode An and cathode Cn (10 independent LEDs, like `wokwi-led-bar-graph`).
 * Brightness is the average current since the previous `getState` call, so PWM dims segments.
 */
export class LedBarGraph extends Part {
  private readonly segments: Segment[] = [];

  constructor(
    id: string,
    readonly color: LedColor = 'red',
  ) {
    super(id, 'led-bar-graph');
    for (let n = 1; n <= SEGMENTS; n++) {
      const diode = this.addElement(new DiodeElement(this.addPin(`A${n}`), this.addPin(`C${n}`), FORWARD_VOLTAGE[color], SERIES_RESISTANCE));
      const segment: Segment = { diode, lastCurrent: 0, lastChange: 0, windowStart: 0, charge: 0 };
      diode.onSolved = () => this.onSegmentCurrent(n, segment);
      this.segments.push(segment);
    }
  }

  getState(): PartState {
    const now = this.sim.now;
    const brightness = this.segments.map((s) => {
      const charge = s.charge + s.lastCurrent * (now - s.lastChange);
      const span = now - s.windowStart;
      s.windowStart = now;
      s.lastChange = now;
      s.charge = 0;
      return Math.min(1, (span > 0 ? charge / span : s.lastCurrent) / NOMINAL_CURRENT);
    });
    return { color: this.color, brightness, burned: this.segments.map((s) => s.diode.burned) };
  }

  private onSegmentCurrent(n: number, s: Segment): void {
    const now = this.sim.now;
    const current = s.diode.current;
    s.charge += s.lastCurrent * (now - s.lastChange);
    s.lastChange = now;
    s.lastCurrent = current;
    const label = `${this.id} segment ${n}`;
    warnLedReverse(this, `${this.id}:${n}`, label, s.diode.cathode.voltage - s.diode.anode.voltage);
    if (current > BURN_CURRENT) {
      s.diode.burned = true;
      s.diode.conducting = false;
      s.lastCurrent = 0;
      this.sim.circuit.warn(
        `${this.id}:${n}:burned`,
        t(`${label}: LED yandı (${(current * 1000).toFixed(0)} mA).`, `${label}: LED burned out (${(current * 1000).toFixed(0)} mA).`),
        'error',
        {
          partId: this.id,
          hint: hint(),
        },
      );
      this.sim.circuit.markElementDirty(s.diode);
    } else if (current > WARN_CURRENT) {
      this.sim.circuit.warn(
        `${this.id}:${n}:overcurrent`,
        t(
          `${label}: LED akımı ${(current * 1000).toFixed(0)} mA (önerilen ≤20 mA), uzun sürede bozulur.`,
          `${label}: LED current is ${(current * 1000).toFixed(0)} mA (≤20 mA recommended) and will degrade over time.`,
        ),
        'warning',
        { partId: this.id, hint: hint() },
      );
    }
  }
}
