import { NS_PER_S, Part, PartState, Pin, ScheduledEvent, ms, t, us } from '@sim/core';
import { warnLedReverse, warnUnpowered, watchSupply } from './diagnostics';
import { DiodeElement } from './led';
import { ResistanceElement } from './passive';

const supplyOk = (vcc: Pin, gnd: Pin, min: number): boolean => {
  const v = vcc.voltage - gnd.voltage;
  return !Number.isNaN(v) && v >= min;
};

// Servo.h maps write(0..180) to 544..2400 us; a real SG90 follows the same pulse range closely enough.
const SERVO_MIN_PULSE = us(544);
const SERVO_MAX_PULSE = us(2400);
const SERVO_SPEED_DEG_PER_S = 600; // SG90: 0.1 s / 60 deg at 4.8 V

/** Hobby servo (SG90): reads the PWM pulse width and moves towards the commanded angle at a finite speed. */
export class Servo extends Part {
  readonly gnd = this.addPin('GND');
  readonly vplus = this.addPin('V+');
  readonly pwm = this.addPin('PWM');
  private riseAt = -1;
  private target = 0;
  private startAngle = 0;
  private moveStart = 0;
  private lastPulse = 0;

  constructor(id: string) {
    super(id, 'servo');
    watchSupply(this, this.vplus, this.gnd, { name: 'servo', max: 6.5, current: () => (this.angle !== this.target ? 0.25 : 0.01) });
    this.pwm.onChange(() => this.onEdge());
  }

  /** Angle in degrees at the current simulated time. */
  get angle(): number {
    const travelled = ((this.sim.now - this.moveStart) / NS_PER_S) * SERVO_SPEED_DEG_PER_S;
    const delta = this.target - this.startAngle;
    return Math.abs(delta) <= travelled ? this.target : this.startAngle + Math.sign(delta) * travelled;
  }

  get pulseWidth(): number {
    return this.lastPulse;
  }

  getState(): PartState {
    return { angle: this.angle, target: this.target, pulseUs: this.lastPulse / 1000 };
  }

  private onEdge(): void {
    const high = this.pwm.isHigh(5, false) && !Number.isNaN(this.gnd.voltage);
    if (high && this.riseAt < 0) {
      this.riseAt = this.sim.now;
      return;
    }
    if (high || this.riseAt < 0) return;
    const width = this.sim.now - this.riseAt;
    this.riseAt = -1;
    // Anything far outside the servo pulse range (e.g. 490 Hz analogWrite) is ignored by the servo's controller.
    if (width < us(300) || width > us(3000)) {
      this.sim.circuit.warn(
        `${this.id}:pulse`,
        t(
          `${this.id}: servo ${(width / 1000).toFixed(0)} µs darbe aldı; 544–2400 µs bekleniyor.`,
          `${this.id}: servo received a ${(width / 1000).toFixed(0)} µs pulse; expected 544–2400 µs.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            'analogWrite() 490/980 Hz PWM üretir, servo bunu anlamaz. #include <Servo.h> ekle, Servo s; s.attach(pin); ' +
              's.write(0..180) kullan. Servo kütüphanesi Uno\'da pin 9-10\'daki analogWrite\'ı devre dışı bırakır.',
            'analogWrite() outputs 490/980 Hz PWM, which servos do not understand. Add #include <Servo.h> and use Servo s; ' +
              's.attach(pin); s.write(0..180). Note that the Servo library disables analogWrite on Uno pins 9 and 10.',
          ),
        },
      );
      return;
    }
    if (!supplyOk(this.vplus, this.gnd, 4)) {
      warnUnpowered(this, t('servonun', 'servo'), t('V+ (kırmızı)', 'V+ (red)'));
      return;
    }
    this.lastPulse = width;
    const clamped = Math.min(SERVO_MAX_PULSE, Math.max(SERVO_MIN_PULSE, width));
    const target = ((clamped - SERVO_MIN_PULSE) / (SERVO_MAX_PULSE - SERVO_MIN_PULSE)) * 180;
    if (Math.abs(target - this.target) < 0.01) return;
    this.startAngle = this.angle;
    this.moveStart = this.sim.now;
    this.target = target;
  }
}

/** Passive piezo buzzer: reports the frequency of the square wave across pins 1 and 2. */
export class Buzzer extends Part {
  readonly plus = this.addPin('1');
  readonly minus = this.addPin('2');
  private high = false;
  private lastRise = -1;
  private period = 0;

  constructor(id: string) {
    super(id, 'buzzer');
    // Piezo disc: high but finite leakage, so a pin wired only to the buzzer is not reported as floating.
    this.addElement(new ResistanceElement(this.plus, this.minus, 1e6));
    const onChange = () => this.onEdge();
    this.plus.onChange(onChange);
    this.minus.onChange(onChange);
  }

  /** Current tone frequency in Hz, 0 when silent. */
  get frequency(): number {
    if (this.period <= 0 || this.lastRise < 0) return 0;
    const silentAfter = Math.max(2.5 * this.period, ms(30));
    return this.sim.now - this.lastRise > silentAfter ? 0 : NS_PER_S / this.period;
  }

  getState(): PartState {
    const f = this.frequency;
    return { frequency: f >= 20 && f <= 20_000 ? f : 0 };
  }

  private onEdge(): void {
    const v = this.plus.voltage - this.minus.voltage;
    // Piezo discs are not polarised: a square wave on either leg makes sound.
    const high = !Number.isNaN(v) && Math.abs(v) > 2.5;
    if (high === this.high) return;
    this.high = high;
    if (!high) return;
    if (this.lastRise >= 0) this.period = this.sim.now - this.lastRise;
    this.lastRise = this.sim.now;
  }
}

export type RelayTrigger = 'high' | 'low';

const RELAY_COIL_RESISTANCE = 70; // 5 V SRD-05VDC coil, ~71 mA
const RELAY_OPERATE_TIME = ms(10);
const RELAY_RELEASE_TIME = ms(5);
const CONTACT_RESISTANCE = 0.05;

/**
 * 1-channel 5 V relay module. Active-high modules have a transistor input (IN pulled down ~10 kΩ);
 * active-low modules drive an optocoupler LED from VCC, so IN idles high.
 */
export class RelayModule extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly input = this.addPin('IN');
  readonly com = this.addPin('COM');
  readonly no = this.addPin('NO');
  readonly nc = this.addPin('NC');
  private readonly coil: ResistanceElement;
  private readonly toNo: ResistanceElement;
  private readonly toNc: ResistanceElement;
  private energized = false;
  private closedNo = false;
  private pending: ScheduledEvent | null = null;

  constructor(
    id: string,
    readonly trigger: RelayTrigger = 'high',
  ) {
    super(id, 'relay-module');
    watchSupply(this, this.vcc, this.gnd, { name: t('röle modülü', 'relay module'), max: 6.2 });
    this.addElement(
      trigger === 'high'
        ? new ResistanceElement(this.input, this.gnd, 10_000)
        : new ResistanceElement(this.vcc, this.input, 1_000),
    );
    this.coil = this.addElement(new ResistanceElement(this.vcc, this.gnd, Number.POSITIVE_INFINITY));
    this.toNo = this.addElement(new ResistanceElement(this.com, this.no, Number.POSITIVE_INFINITY));
    this.toNc = this.addElement(new ResistanceElement(this.com, this.nc, CONTACT_RESISTANCE));
    const onChange = () => this.update();
    this.vcc.onChange(onChange);
    this.gnd.onChange(onChange);
    this.input.onChange(onChange);
  }

  get on(): boolean {
    return this.closedNo;
  }

  getState(): PartState {
    return { on: this.closedNo, energized: this.energized, powered: supplyOk(this.vcc, this.gnd, 3.5) };
  }

  private update(): void {
    const powered = supplyOk(this.vcc, this.gnd, 3.5);
    const vin = this.input.voltage - this.gnd.voltage;
    if (!powered && this.trigger === 'high' && vin > 2.5) warnUnpowered(this, t('röle modülünün', 'relay module'), 'VCC', '5V');
    const active =
      powered &&
      !Number.isNaN(vin) &&
      (this.trigger === 'high' ? vin > 2.5 : this.vcc.voltage - this.input.voltage > 1.5);
    if (active === this.energized) return;
    this.energized = active;
    this.sim.schedule(0, () => this.setResistance(this.coil, active ? RELAY_COIL_RESISTANCE : Number.POSITIVE_INFINITY));
    this.sim.cancel(this.pending);
    this.pending = this.sim.schedule(active ? RELAY_OPERATE_TIME : RELAY_RELEASE_TIME, () => {
      this.pending = null;
      this.closedNo = active;
      this.setResistance(this.toNo, active ? CONTACT_RESISTANCE : Number.POSITIVE_INFINITY);
      this.setResistance(this.toNc, active ? Number.POSITIVE_INFINITY : CONTACT_RESISTANCE);
    });
  }

  private setResistance(element: ResistanceElement, r: number): void {
    if (element.resistance === r) return;
    element.resistance = r;
    this.sim.circuit.markElementDirty(element);
  }
}

export type SevenSegmentCommon = 'cathode' | 'anode';

const SEGMENTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'DP'] as const;
const SEGMENT_VF = 1.8;
const SEGMENT_ON_CURRENT = 0.0005; // average; multiplexed digits only light a fraction of the time
const SEGMENT_WARN_CURRENT = 0.03;
const SEGMENT_BURN_CURRENT = 0.1;

/** Integrates a current over time so PWM / multiplexing show up as an average. */
class ChargeMeter {
  private last = 0;
  private lastChange = 0;
  private windowStart = 0;
  private charge = 0;

  update(now: number, current: number): void {
    this.charge += this.last * (now - this.lastChange);
    this.lastChange = now;
    this.last = current;
  }

  /** Average current since the previous call. */
  take(now: number): number {
    const charge = this.charge + this.last * (now - this.lastChange);
    const span = now - this.windowStart;
    this.windowStart = this.lastChange = now;
    this.charge = 0;
    return span > 0 ? charge / span : this.last;
  }
}

/**
 * 1, 2 or 4 digit 7-segment display (pinouts of 5611BH, CL5621C, KW4-56). Every segment of every digit is
 * an LED between its segment pin and the digit's common pin, so multiplexing works as on real hardware.
 */
export class SevenSegment extends Part {
  private readonly meters: ChargeMeter[] = [];
  private colonMeter: ChargeMeter | null = null;

  constructor(
    id: string,
    readonly digits: 1 | 2 | 4 = 1,
    readonly common: SevenSegmentCommon = 'cathode',
  ) {
    super(id, '7segment');
    const segPins = SEGMENTS.map((s) => this.addPin(s));
    let commons: Pin[];
    if (digits === 1) {
      const c1 = this.addPin('COM.1');
      const c2 = this.addPin('COM.2');
      this.addElement(new ResistanceElement(c1, c2, 0.01));
      commons = [c1];
    } else {
      commons = Array.from({ length: digits }, (_, i) => this.addPin(`DIG${i + 1}`));
    }
    for (const com of commons) for (const seg of segPins) this.addSegment(seg, com, this.meters);
    if (digits === 4) {
      const meters: ChargeMeter[] = [];
      this.addSegment(this.addPin('CLN'), this.addPin('COM'), meters);
      this.colonMeter = meters[0];
    }
  }

  getState(): PartState {
    const now = this.sim.now;
    return {
      segments: this.meters.map((m) => (m.take(now) > SEGMENT_ON_CURRENT ? 1 : 0)),
      colon: this.colonMeter ? this.colonMeter.take(now) > SEGMENT_ON_CURRENT : false,
    };
  }

  private addSegment(segment: Pin, com: Pin, meters: ChargeMeter[]): void {
    const [anode, cathode] = this.common === 'cathode' ? [segment, com] : [com, segment];
    const diode = this.addElement(new DiodeElement(anode, cathode, SEGMENT_VF, 10));
    const meter = new ChargeMeter();
    diode.onSolved = () => {
      const i = diode.current;
      meter.update(this.sim.now, i);
      warnLedReverse(this, `${this.id}:${segment.name}`, `${this.id} ${segment.name}`, cathode.voltage - anode.voltage);
      if (i > SEGMENT_BURN_CURRENT) {
        this.sim.circuit.warn(
          `${this.id}:${segment.name}:burned`,
          t(
            `${this.id}: ${segment.name} segment akımı ${(i * 1000).toFixed(0)} mA; segment LED'i yanar.`,
            `${this.id}: ${segment.name} segment current is ${(i * 1000).toFixed(0)} mA; the segment LED burns out.`,
          ),
          'error',
          {
            partId: this.id,
            hint: t(
              'Segment hattına ~220 Ω seri direnç koy (A–G, DP için ayrı ayrı).',
              'Place a ~220 Ω current-limiting resistor on each segment line (separately for A–G and DP).',
            ),
          },
        );
      }
      if (i > SEGMENT_WARN_CURRENT) {
        this.sim.circuit.warn(
          `${this.id}:overcurrent`,
          t(
            `${this.id}: segment akımı ${(i * 1000).toFixed(0)} mA (≤20 mA önerilir).`,
            `${this.id}: segment current is ${(i * 1000).toFixed(0)} mA (≤20 mA recommended).`,
          ),
          'warning',
          {
            partId: this.id,
            hint: t(
              'Her segment hattına (A–G, DP) ayrı ~220 Ω direnç koy. Ortak uca tek direnç koyma: yanan segment sayısına göre ' +
                'parlaklık değişir. Çok haneli ekranda ortak uçlar (DIG) pin başına 40 mA\'yı aşabilir; transistörle sür.',
              'Place a separate ~220 Ω resistor on each segment line (A–G, DP). Do not use a single resistor on the common pin: ' +
                'brightness will vary with the number of lit segments. On multi-digit displays, common pins (DIG) can exceed 40 mA per pin; drive them with transistors.',
            ),
          },
        );
      }
    };
    meters.push(meter);
  }
}

