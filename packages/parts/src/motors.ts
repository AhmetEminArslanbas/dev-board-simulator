import { NS_PER_S, Part, PartState, Pin, ScheduledEvent, ms, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchDriverCurrent, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

const refGnd = (gnd: Pin): number => (Number.isNaN(gnd.voltage) ? 0 : gnd.voltage);

/** Voltage of a supply pin above `gnd`, 0 when the pin has no real source behind it. */
const supplyOf = (vcc: Pin, gnd: Pin): number => {
  if (Number.isNaN(gnd.voltage)) return 0;
  const v = vcc.voltage - refGnd(gnd);
  return hasSource(vcc) && !Number.isNaN(v) && refGnd(gnd) < 0.8 ? v : 0;
};

// --- 28BYJ-48 + ULN2003 ---

/** Coil patterns (bit i = INi+1) of the 8 half-step positions; 4 positions per electrical cycle of the 2-coil full step. */
const HALF_STATES = [0b0001, 0b0011, 0b0010, 0b0110, 0b0100, 0b1100, 0b1000, 0b1001];
const HALF_STEPS_PER_REV = 4096; // 28BYJ-48 geared 1:64: 2048 full steps per output revolution
/** ~15 RPM at 2048 full steps/rev; faster than this the pull-in torque is not enough and the rotor skips. */
const MIN_HALF_STEP_INTERVAL = us(900);
const COIL_RESISTANCE = 50; // 5 V / 50 ohm = 100 mA per energised coil
const ULN_INPUT_PULLDOWN = 10_000;
const INPUT_SETTLE = us(50);

/** 28BYJ-48 unipolar stepper on its ULN2003 driver board (IN1-IN4, + / - supply). Tracks the energising sequence. */
export class Stepper28byj extends Part {
  readonly inputs = [1, 2, 3, 4].map((n) => this.addPin(`IN${n}`));
  readonly plus = this.addPin('+');
  readonly minus = this.addPin('-');
  private readonly coils: ResistanceElement;
  private fieldIndex = -1;
  private units = 0;
  private lastStep = Number.NEGATIVE_INFINITY;
  private missed = 0;
  private pattern = 0;
  private settling: ScheduledEvent | null = null;

  constructor(id: string) {
    super(id, 'stepper-28byj');
    watchSupply(this, this.plus, this.minus, { name: t('ULN2003 kartı', 'ULN2003 board'), max: 13, recommended: 6 });
    for (const input of this.inputs) {
      this.addElement(new ResistanceElement(input, this.minus, ULN_INPUT_PULLDOWN));
      input.onChange(() => this.update());
    }
    this.coils = this.addElement(new ResistanceElement(this.plus, this.minus, Number.POSITIVE_INFINITY));
    this.plus.onChange(() => this.update());
  }

  protected onAttach(): void {
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t('ULN2003 kartının', 'ULN2003 board'), t('+ (kırmızı)', '+ (red)'), '5V');
    });
  }

  get powered(): boolean {
    return supplyOf(this.plus, this.minus) >= 3.5;
  }

  /** Output shaft angle in degrees (accumulates beyond 360). */
  get angle(): number {
    return (this.units * 360) / HALF_STEPS_PER_REV;
  }

  getState(): PartState {
    return {
      angle: this.angle,
      angleMod: ((this.angle % 360) + 360) % 360,
      fullSteps: this.units / 2,
      phases: this.pattern,
      missedSteps: this.missed,
      powered: this.powered,
    };
  }

  /** The four inputs are written one after another (a few µs apart); look at the pattern only after they settled. */
  private update(): void {
    if (this.settling) return;
    this.settling = this.sim.schedule(INPUT_SETTLE, () => {
      this.settling = null;
      this.evaluate();
    });
  }

  private evaluate(): void {
    this.pattern = this.inputs.reduce((acc, pin, i) => acc | (pin.isHigh(5, false) ? 1 << i : 0), 0);
    const active = this.pattern.toString(2).split('1').length - 1;
    this.setCoilResistance(active);
    if (active === 0) return;
    if (!this.powered) {
      warnUnpowered(this, t('ULN2003 kartının', 'ULN2003 board'), t('+ (kırmızı)', '+ (red)'), '5V');
      return;
    }
    const index = HALF_STATES.indexOf(this.pattern);
    if (index >= 0) this.followField(index);
  }

  private setCoilResistance(active: number): void {
    const r = active > 0 ? COIL_RESISTANCE / active : Number.POSITIVE_INFINITY;
    if (this.coils.resistance === r) return;
    this.coils.resistance = r;
    this.sim.circuit.markElementDirty(this.coils);
  }

  private followField(index: number): void {
    if (this.fieldIndex < 0) {
      this.fieldIndex = index;
      return;
    }
    let delta = (index - this.fieldIndex + 8) % 8;
    if (delta > 4) delta -= 8;
    this.fieldIndex = index;
    if (delta === 0 || delta === 4) return;
    const now = this.sim.now;
    const interval = now - this.lastStep;
    this.lastStep = now;
    // A rotor that cannot keep up stalls until the drive slows down, so a skipped step also restarts the interval.
    if (interval < Math.abs(delta) * MIN_HALF_STEP_INTERVAL) {
      this.missed += Math.abs(delta);
      this.warnTooFast(interval);
      return;
    }
    this.units += delta;
  }

  private warnTooFast(interval: number): void {
    this.sim.circuit.warn(
      `${this.id}:skipped`,
      t(
        `${this.id}: adımlar ${(interval / 1e6).toFixed(2)} ms arayla geldi, motor adım kaçırıyor (açı ilerlemiyor).`,
        `${this.id}: steps arrived ${(interval / 1e6).toFixed(2)} ms apart; motor is skipping steps (angle not advancing).`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          '28BYJ-48 en çok ~15 RPM döner (tam adımda ~500 adım/s, yarım adımda ~1000 adım/s). Stepper kütüphanesinde setSpeed(10) ' +
            "kullan; AccelStepper'da setMaxSpeed(500) ve setAcceleration(200) ile yavaş hızlan. Adımlar arasında delay() 2 ms'den kısa olmasın.",
          '28BYJ-48 tops out at ~15 RPM (~500 full steps/s, ~1000 half steps/s). Use setSpeed(10) with the Stepper library, ' +
            'or ramp up slowly in AccelStepper with setMaxSpeed(500) and setAcceleration(200). Keep delay() between steps at least 2 ms.',
        ),
      },
    );
  }
}

// --- A4988 + NEMA17 ---

const NEMA_FULL_STEPS = 200;
const MICROSTEP_UNITS = 16; // angle bookkeeping in 1/16 steps
const A4988_MIN_PULSE = us(1);
const LOGIC_REF = 3.3;
const MS_TABLE: Record<number, number> = { 0b000: 1, 0b001: 2, 0b010: 4, 0b011: 8, 0b111: 16 };

/**
 * A4988 stepper driver carrier with a NEMA17 (1.8 deg) motor attached to 1A/1B/2A/2B. Every STEP rising edge moves one
 * microstep (MS1-MS3). The motor is part of this component: the coil pins only mark the motor header.
 * Not modelled: current limit (Vref), chopper decay modes, step loss at high speed.
 */
export class A4988 extends Part {
  readonly vmot = this.addPin('VMOT');
  readonly gndMotor = this.addPin('GND.1');
  readonly coil2b = this.addPin('2B');
  readonly coil2a = this.addPin('2A');
  readonly coil1a = this.addPin('1A');
  readonly coil1b = this.addPin('1B');
  readonly vdd = this.addPin('VDD');
  readonly gndLogic = this.addPin('GND.2');
  readonly dir = this.addPin('DIR');
  readonly step = this.addPin('STEP');
  readonly sleep = this.addPin('SLEEP');
  readonly reset = this.addPin('RESET');
  readonly ms3 = this.addPin('MS3');
  readonly ms2 = this.addPin('MS2');
  readonly ms1 = this.addPin('MS1');
  readonly enable = this.addPin('EN');
  private units16 = 0;
  private stepCount = 0;
  private stepHigh = false;
  private riseAt = 0;

  constructor(id: string) {
    super(id, 'a4988');
    watchSupply(this, this.vdd, this.gndLogic, { name: t('A4988 mantık beslemesi', 'A4988 logic supply'), max: 5.5, current: 0.005 });
    watchSupply(this, this.vmot, this.gndMotor, { name: t('A4988 motor beslemesi', 'A4988 motor supply'), max: 35 });
    this.addElement(new ResistanceElement(this.gndMotor, this.gndLogic, 0.01));
    for (const pin of [this.enable, this.ms1, this.ms2, this.ms3]) {
      this.addElement(new ResistanceElement(pin, this.gndLogic, 100_000));
    }
    this.addElement(new ResistanceElement(this.sleep, this.vdd, 1_000_000));
    this.step.onChange(() => this.onStep());
  }

  protected onAttach(): void {
    this.sim.schedule(ms(10), () => this.checkWiring());
  }

  get microstepFactor(): number {
    const bits = (this.ms1.isHigh(LOGIC_REF) ? 1 : 0) | (this.ms2.isHigh(LOGIC_REF) ? 2 : 0) | (this.ms3.isHigh(LOGIC_REF) ? 4 : 0);
    return MS_TABLE[bits] ?? 16;
  }

  /** Shaft angle in degrees (accumulates beyond 360). */
  get angle(): number {
    return (this.units16 * 360) / (NEMA_FULL_STEPS * MICROSTEP_UNITS);
  }

  private get logicPowered(): boolean {
    return supplyOf(this.vdd, this.gndLogic) >= 2.8;
  }

  private get motorSupply(): number {
    return supplyOf(this.vmot, this.gndMotor);
  }

  getState(): PartState {
    return {
      angle: this.angle,
      angleMod: ((this.angle % 360) + 360) % 360,
      microsteps: this.microstepFactor,
      stepCount: this.stepCount,
      stepsPerRev: NEMA_FULL_STEPS * this.microstepFactor,
      enabled: !this.enable.isHigh(LOGIC_REF),
      motorPowered: this.motorSupply >= 4.5,
      logicPowered: this.logicPowered,
    };
  }

  private checkWiring(): void {
    if (!this.logicPowered) warnUnpowered(this, t('A4988 mantık beslemesi (VDD)', 'A4988 logic supply (VDD)'), 'VDD', '5V');
    if (this.reset.floating) this.warnResetFloating();
  }

  private warnResetFloating(): void {
    this.sim.circuit.warn(
      `${this.id}:reset-floating`,
      t(
        `${this.id}: RESET pini boşta; A4988 sürücü çalışmaz (motor adım atmaz).`,
        `${this.id}: RESET pin is floating; A4988 driver will not operate (motor will not step).`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          'RESET pinini SLEEP pinine bağla (SLEEP kart üzerinde pull-up ile HIGH kalır) ya da bir dijital pine bağlayıp HIGH yap. ' +
            'SLEEP LOW olursa sürücü uykuya geçer; kullanmıyorsan RESET ile SLEEP arasına tek tel yeterli.',
          'Tie RESET to SLEEP (SLEEP is pulled HIGH onboard) or drive it HIGH from a digital pin. ' +
            'Pulling SLEEP LOW puts the driver to sleep; if unused, a single jumper between RESET and SLEEP is enough.',
        ),
      },
    );
  }

  private onStep(): void {
    const high = this.step.isHigh(LOGIC_REF, false);
    if (high === this.stepHigh) return;
    this.stepHigh = high;
    const now = this.sim.now;
    if (!high) {
      if (now - this.riseAt < A4988_MIN_PULSE) this.warnShortPulse(now - this.riseAt);
      return;
    }
    this.riseAt = now;
    this.stepMotor();
  }

  private stepMotor(): void {
    if (!this.logicPowered) {
      warnUnpowered(this, t('A4988 mantık beslemesi (VDD)', 'A4988 logic supply (VDD)'), 'VDD', '5V');
      return;
    }
    if (this.reset.floating) {
      this.warnResetFloating();
      return;
    }
    if (!this.reset.isHigh(LOGIC_REF)) return;
    if (!this.sleep.isHigh(LOGIC_REF)) {
      this.sim.circuit.warn(
        `${this.id}:asleep`,
        t(
          `${this.id}: SLEEP LOW iken STEP darbesi geldi; sürücü uykuda, motor hareket etmiyor.`,
          `${this.id}: STEP pulse received while SLEEP is LOW; driver is asleep and motor is not moving.`,
        ),
        'info',
        {
          partId: this.id,
          hint: t('SLEEP pinini boş bırak (kartta pull-up var) ya da HIGH yap.', 'Leave SLEEP floating (pulled up onboard) or drive it HIGH.'),
        },
      );
      return;
    }
    if (this.enable.isHigh(LOGIC_REF)) return;
    const supply = this.motorSupply;
    if (supply < 4.5) {
      this.sim.circuit.warn(
        `${this.id}:no-vmot`,
        t(
          `${this.id}: VMOT beslemesi yok (${supply.toFixed(1)} V); motor adım atmıyor.`,
          `${this.id}: no VMOT supply (${supply.toFixed(1)} V); motor is not stepping.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            "VMOT pinine motor besleme gerilimini (8–35 V, 100 µF kondansatörle) bağla, VMOT yanındaki GND'yi ortak toprağa bağla.",
            'Connect motor supply (8–35 V with a 100 µF decoupling capacitor) to VMOT and connect the adjacent GND to common ground.',
          ),
        },
      );
      return;
    }
    if (supply < 8) {
      this.sim.circuit.warn(
        `${this.id}:low-vmot`,
        t(
          `${this.id}: VMOT ${supply.toFixed(1)} V; A4988 için en az 8 V gerekir (simülasyon yine de çalıştırır).`,
          `${this.id}: VMOT is ${supply.toFixed(1)} V; A4988 requires at least 8 V (simulation still runs it).`,
        ),
        'info',
        {
          partId: this.id,
          hint: t("Gerçek devrede VMOT'a 8–35 V bağla; 5 V ile sürücü güvenilir çalışmaz.", 'In a real circuit, supply 8–35 V to VMOT; the driver does not operate reliably at 5 V.'),
        },
      );
    }
    const factor = this.microstepFactor;
    const direction = this.dir.isHigh(LOGIC_REF) ? 1 : -1;
    this.units16 += (direction * MICROSTEP_UNITS) / factor;
    this.stepCount++;
  }

  private warnShortPulse(width: number): void {
    this.sim.circuit.warn(
      `${this.id}:short-pulse`,
      t(
        `${this.id}: STEP darbesi ${width.toFixed(0)} ns; A4988 en az 1 µs HIGH ister.`,
        `${this.id}: STEP pulse is ${width.toFixed(0)} ns; A4988 requires at least 1 µs HIGH.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "STEP'i HIGH yaptıktan sonra delayMicroseconds(2) bekle, sonra LOW yap. AccelStepper DRIVER modunda setMinPulseWidth(2) kullanabilirsin.",
          'After setting STEP HIGH, wait delayMicroseconds(2) before setting it LOW. In AccelStepper DRIVER mode, you can use setMinPulseWidth(2).',
        ),
      },
    );
  }
}

// --- L298N + DC motor ---

const L298N_SOURCE_DROP = 1.2;
const L298N_SINK_DROP = 0.8; // total ~2 V drop between supply and motor
const L298N_OUT_RESISTANCE = 1;
const LOGIC_HIGH = 5;

/** Dual H-bridge board. ENA/ENB jumpers (default fitted) keep the channel permanently enabled. */
export class L298n extends Part {
  readonly inputs = [1, 2, 3, 4].map((n) => this.addPin(`IN${n}`));
  readonly enA = this.addPin('ENA');
  readonly enB = this.addPin('ENB');
  readonly outputs = [1, 2, 3, 4].map((n) => this.addPin(`OUT${n}`));
  readonly supply12 = this.addPin('12V');
  readonly gnd = this.addPin('GND');
  readonly supply5 = this.addPin('5V');

  constructor(
    id: string,
    readonly enAJumper = true,
    readonly enBJumper = true,
  ) {
    super(id, 'l298n');
    watchDriverCurrent(this, this.outputs, 'L298N', 2, 3);
    watchSupply(this, this.supply5, this.gnd, { name: t('L298N mantık beslemesi', 'L298N logic supply'), max: 7, current: 0.036 });
    watchSupply(this, this.supply12, this.gnd, { name: t('L298N motor beslemesi', 'L298N motor supply'), max: 35 });
    const listener = () => this.update();
    for (const pin of [...this.inputs, this.enA, this.enB, this.supply12, this.supply5, this.gnd]) pin.onChange(listener);
  }

  protected onAttach(): void {
    this.sim.schedule(ms(10), () => {
      this.update();
      if (!this.motorSupplyOk) warnUnpowered(this, t('L298N motor beslemesi (12V)', 'L298N motor supply (12V)'), t('12V pini', '12V pin'), t('harici motor kaynağı', 'external motor supply'));
    });
  }

  private get motorSupplyOk(): boolean {
    return supplyOf(this.supply12, this.gnd) >= 5;
  }

  private get logicOk(): boolean {
    return supplyOf(this.supply5, this.gnd) >= 4.5 || supplyOf(this.supply12, this.gnd) >= 7;
  }

  getState(): PartState {
    return {
      motorSupply: supplyOf(this.supply12, this.gnd),
      logicOk: this.logicOk,
      enA: this.channelEnabled(0),
      enB: this.channelEnabled(1),
      out: this.outputs.map((p) => (Number.isNaN(p.voltage) ? 0 : Math.round(p.voltage * 10) / 10)),
    };
  }

  private channelEnabled(channel: 0 | 1): boolean {
    const [pin, jumper] = channel === 0 ? [this.enA, this.enAJumper] : [this.enB, this.enBJumper];
    return jumper || pin.isHigh(LOGIC_HIGH, false);
  }

  private update(): void {
    this.checkJumperConflict();
    const ready = this.motorSupplyOk && this.logicOk;
    if (!ready && this.motorSupplyOk && !this.logicOk) this.warnLogic();
    const vs = supplyOf(this.supply12, this.gnd);
    const ground = refGnd(this.gnd);
    for (let i = 0; i < 4; i++) {
      const out = this.outputs[i];
      if (!ready || !this.channelEnabled(i < 2 ? 0 : 1)) {
        out.release();
      } else if (this.inputs[i].isHigh(LOGIC_HIGH, false)) {
        out.drive(vs - L298N_SOURCE_DROP + ground, L298N_OUT_RESISTANCE);
      } else {
        out.drive(ground + L298N_SINK_DROP, L298N_OUT_RESISTANCE);
      }
    }
  }

  private checkJumperConflict(): void {
    for (const [pin, jumper, name] of [
      [this.enA, this.enAJumper, 'ENA'],
      [this.enB, this.enBJumper, 'ENB'],
    ] as const) {
      if (!jumper || !pin.net?.pins.some((p) => p !== pin && p.thevenin)) continue;
      this.sim.circuit.warn(
        `${this.id}:${name}-jumper`,
        t(
          `${this.id}: ${name} jumper'ı takılıyken ${name} pinine sinyal bağlı; jumper kanalı sürekli etkin tutar, PWM/LOW etkisiz.`,
          `${this.id}: signal is wired to ${name} while the ${name} jumper is fitted; the jumper keeps the channel permanently enabled, so PWM/LOW has no effect.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            `Hız kontrolü için ${name} jumper'ını çıkar (parça özelliklerinde "${name} jumper" kutusunu kapat) ve ${name} pinini PWM pinine (~3, 5, 6, 9, 10, 11) bağla.`,
            `For speed control, remove the ${name} jumper (uncheck "${name} jumper" in part properties) and connect ${name} to a PWM pin (~3, 5, 6, 9, 10, 11).`,
          ),
        },
      );
    }
  }

  private warnLogic(): void {
    this.sim.circuit.warn(
      `${this.id}:logic`,
      t(`${this.id}: L298N mantık beslemesi (5V) yok; çıkışlar kapalı.`, `${this.id}: L298N has no logic supply (5V); outputs are disabled.`),
      'warning',
      {
        partId: this.id,
        hint: t(
          "12V pini 7 V ve üzerindeyse kart üzerindeki regülatör 5 V üretir. Daha düşük gerilimde 5V pinini kartın 5V'una bağla.",
          'When the 12V pin is 7 V or higher, the onboard regulator generates 5 V. At lower voltages, connect the 5V pin to the board\'s 5V rail.',
        ),
      },
    );
  }
}

const NOMINAL_RPM = 200; // at the rated voltage
const MAX_RPM = 300;
const START_FRACTION = 0.13; // stalls below ~13 % of the rated voltage
const MECH_TAU = ms(100);
const BRAKE_TAU = ms(30);
const COAST_TAU = ms(400);
const MOTOR_TICK = ms(10);
const ARMATURE_OHMS_PER_VOLT = 8 / 6; // 6 V motor: 8 ohm (0.75 A); 12 V motor: 16 ohm

/** Hobby DC motor (rated 3-24 V, 200 RPM at the rated voltage): first-order speed response to the PWM-averaged terminal voltage. */
export class DcMotor extends Part {
  readonly plus = this.addPin('M+');
  readonly minus = this.addPin('M-');
  private omega = 0; // RPM, positive = clockwise
  private angleDeg = 0;
  private voltage = 0;
  private integral = 0;
  private lastChange = 0;
  private lastTime = 0;
  private braking = false;
  private tick: ScheduledEvent | null = null;

  constructor(
    id: string,
    readonly ratedVoltage = 6,
  ) {
    super(id, 'dc-motor');
    this.addElement(new ResistanceElement(this.plus, this.minus, ratedVoltage * ARMATURE_OHMS_PER_VOLT));
    this.plus.onChange(() => this.onVoltage());
    this.minus.onChange(() => this.onVoltage());
  }

  get rpm(): number {
    this.advance(this.sim.now);
    return this.omega;
  }

  getState(): PartState {
    const rpm = this.rpm;
    return {
      rpm,
      direction: Math.abs(rpm) < 1 ? 'stop' : rpm > 0 ? 'cw' : 'ccw',
      angle: ((this.angleDeg % 360) + 360) % 360,
      voltage: this.voltage,
    };
  }

  private onVoltage(): void {
    const now = this.sim.now;
    this.integral += this.voltage * (now - this.lastChange);
    this.lastChange = now;
    const v = this.plus.voltage - this.minus.voltage;
    this.voltage = Number.isNaN(v) ? 0 : v;
    this.braking = Math.abs(this.voltage) < 0.1 && !this.plus.floating && !this.minus.floating;
    if (Math.abs(this.voltage) > this.ratedVoltage * 1.5) this.warnOvervoltage();
    this.ensureTick();
  }

  private warnOvervoltage(): void {
    this.sim.circuit.warn(
      `${this.id}:overvoltage`,
      t(
        `${this.id}: motor ${Math.abs(this.voltage).toFixed(1)} V görüyor; anma gerilimi ${this.ratedVoltage} V.`,
        `${this.id}: motor sees ${Math.abs(this.voltage).toFixed(1)} V; rated voltage is ${this.ratedVoltage} V.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          `Motor özelliklerinden anma gerilimini doğru seç (ör. 12 V motor), ya da PWM ile (analogWrite) yavaşlat / besleme gerilimini ` +
            `${this.ratedVoltage} V civarına indir; anma geriliminin 1,5 katı üstünde sargılar ısınır, fırçalar çabuk aşınır.`,
          `Set the motor's rated voltage in properties (e.g. 12 V motor), or slow it down with PWM (analogWrite) / lower the supply voltage ` +
            `near ${this.ratedVoltage} V; above 1.5× rated voltage the windings overheat and brushes wear quickly.`,
        ),
      },
    );
  }

  private ensureTick(): void {
    if (this.tick) return;
    this.tick = this.sim.schedule(MOTOR_TICK, () => {
      this.tick = null;
      this.advance(this.sim.now);
      if (Math.abs(this.omega) > 0.5 || Math.abs(this.voltage) > 0.01) this.ensureTick();
      else this.omega = 0;
    });
  }

  private advance(now: number): void {
    const dt = now - this.lastTime;
    if (dt <= 0) return;
    const average = (this.integral + this.voltage * (now - this.lastChange)) / dt;
    this.integral = 0;
    this.lastChange = now;
    this.lastTime = now;
    const magnitude = Math.abs(average);
    const rpmPerVolt = NOMINAL_RPM / this.ratedVoltage;
    const stalled = magnitude < this.ratedVoltage * START_FRACTION;
    const target = stalled ? 0 : Math.sign(average) * Math.min(MAX_RPM, magnitude * rpmPerVolt);
    const tau = target !== 0 ? MECH_TAU : this.braking ? BRAKE_TAU : COAST_TAU;
    const next = target + (this.omega - target) * Math.exp(-dt / tau);
    this.angleDeg += ((this.omega + next) / 2) * 6 * (dt / NS_PER_S);
    this.omega = next;
  }
}
