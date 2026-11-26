import { Part, PartInputAction, PartState, Pin, ScheduledEvent, ms, t, us } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

const CLOSED_RESISTANCE = 0.01;
const OPEN_RESISTANCE = Number.POSITIVE_INFINITY;
const MODULE_PULLUP = 10_000;
const POWER_CHECK_DELAY = ms(10);
const MIN_SUPPLY = 3;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const isPowered = (vcc: Pin, gnd: Pin): boolean => {
  const v = vcc.voltage - gnd.voltage;
  return !Number.isNaN(v) && v >= MIN_SUPPLY;
};

/** A mechanical contact between two pins: closed = 0.01 Ω, open = no connection, with deterministic chatter. */
export class BouncingContact {
  private closedState = false;
  private pending: ScheduledEvent[] = [];

  constructor(
    private readonly part: Part,
    readonly element: ResistanceElement,
    private seed = 1,
  ) {
    element.resistance = OPEN_RESISTANCE;
  }

  get closed(): boolean {
    return this.closedState;
  }

  /** Initial state before the part is attached to a simulation (no chatter, no solver notification). */
  preset(closed: boolean): void {
    this.closedState = closed;
    this.element.resistance = closed ? CLOSED_RESISTANCE : OPEN_RESISTANCE;
  }

  /** With `bounce` the contact chatters for ~0.3-1.5 ms (2-4 extra flips) before it settles. */
  set(closed: boolean, bounce = true): void {
    if (closed === this.closedState) return;
    this.closedState = closed;
    for (const event of this.pending) this.part.sim.cancel(event);
    this.pending = [];
    if (!bounce) {
      this.apply(closed);
      return;
    }
    const flips = 2 + ((this.random() * 3) | 0);
    let t = 0;
    for (let k = 0; k < flips; k++) {
      const level = k % 2 === 0 ? closed : !closed;
      this.pending.push(this.part.sim.schedule(t, () => this.apply(level)));
      t += us(40 + this.random() * 200);
    }
    this.pending.push(this.part.sim.schedule(t, () => this.apply(closed)));
  }

  private apply(closed: boolean): void {
    const r = closed ? CLOSED_RESISTANCE : OPEN_RESISTANCE;
    if (this.element.resistance === r) return;
    this.element.resistance = r;
    this.part.sim.circuit.markElementDirty(this.element);
  }

  private random(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0 || 1;
    return this.seed / 0xffffffff;
  }
}

/** Time between two quadrature phases when the knob is turned at a brisk hand speed (one detent ≈ 6 ms). */
const ENCODER_PHASE = ms(1.5);

/** (CLK closed, DT closed) per phase. Idle = both open = both pulled HIGH; clockwise means CLK falls first. */
const CW_PHASES: readonly [boolean, boolean][] = [
  [true, false],
  [true, true],
  [false, true],
  [false, false],
];
const CCW_PHASES: readonly [boolean, boolean][] = [
  [false, true],
  [true, true],
  [true, false],
  [false, false],
];

/**
 * KY-040 rotary encoder. The A/B contacts switch CLK and DT to GND; the module carries 10 kΩ pull-ups from CLK, DT
 * and SW to VCC (the "+" pin), so without VCC the outputs float. One detent is one full 4-phase Gray cycle, with
 * contact bounce on every edge. Input: `set` key `rotate` (+1 clockwise, -1 counter-clockwise), `press`/`release` = push switch.
 */
export class Ky040 extends Part {
  readonly clk = this.addPin('CLK');
  readonly dt = this.addPin('DT');
  readonly sw = this.addPin('SW');
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  private readonly clkContact: BouncingContact;
  private readonly dtContact: BouncingContact;
  private readonly swContact: BouncingContact;
  private busyUntil = 0;
  private position = 0;

  constructor(id: string) {
    super(id, 'ky-040');
    watchSupply(this, this.vcc, this.gnd, { name: 'KY-040', max: Infinity });
    for (const pin of [this.clk, this.dt, this.sw]) this.addElement(new ResistanceElement(this.vcc, pin, MODULE_PULLUP));
    this.clkContact = new BouncingContact(this, this.addElement(new ResistanceElement(this.clk, this.gnd, OPEN_RESISTANCE)), 7);
    this.dtContact = new BouncingContact(this, this.addElement(new ResistanceElement(this.dt, this.gnd, OPEN_RESISTANCE)), 13);
    this.swContact = new BouncingContact(this, this.addElement(new ResistanceElement(this.sw, this.gnd, OPEN_RESISTANCE)), 29);
  }

  /** Detents turned since start (clockwise positive). */
  get detents(): number {
    return this.position;
  }

  rotate(direction: 1 | -1): void {
    const phases = direction > 0 ? CW_PHASES : CCW_PHASES;
    const start = Math.max(this.sim.now, this.busyUntil);
    phases.forEach(([clk, dt], k) => {
      this.sim.scheduleAt(start + k * ENCODER_PHASE, () => {
        this.clkContact.set(clk);
        this.dtContact.set(dt);
      });
    });
    this.busyUntil = start + phases.length * ENCODER_PHASE;
    this.position += direction;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'press') this.swContact.set(true);
    else if (action === 'release') this.swContact.set(false);
    else if (action === 'set' && key === 'rotate' && value) this.rotate(value > 0 ? 1 : -1);
  }

  getState(): PartState {
    return { position: this.position, pressed: this.swContact.closed };
  }

  protected onAttach(): void {
    this.sim.schedule(POWER_CHECK_DELAY, () => {
      if (!isPowered(this.vcc, this.gnd)) warnUnpowered(this, t('KY-040 modülünün', 'KY-040 module'), 'VCC (+)');
    });
  }
}

const JOYSTICK_POT = 10_000;
const SEL_CHECK_DELAY = ms(300);

/**
 * Analog joystick (KY-023 style): two 10 kΩ pots (VERT, HORZ) between VCC and GND and a push switch SEL to GND with no
 * pull-up, so SEL needs INPUT_PULLUP. Input: `set` keys `x` (-1 left .. +1 right) and `y` (-1 up .. +1 down), `press`/`release`.
 * HORZ/VERT read 0 at left/up, 1023 at right/down, about 512 at rest.
 */
export class AnalogJoystick extends Part {
  readonly vcc = this.addPin('VCC');
  readonly vert = this.addPin('VERT');
  readonly horz = this.addPin('HORZ');
  readonly sel = this.addPin('SEL');
  readonly gnd = this.addPin('GND');
  private readonly horzPot: [ResistanceElement, ResistanceElement];
  private readonly vertPot: [ResistanceElement, ResistanceElement];
  private readonly select: BouncingContact;
  private x = 0;
  private y = 0;

  constructor(id: string) {
    super(id, 'analog-joystick');
    watchSupply(this, this.vcc, this.gnd, { name: 'joystick', max: Infinity });
    this.horzPot = [
      this.addElement(new ResistanceElement(this.vcc, this.horz, 1)),
      this.addElement(new ResistanceElement(this.horz, this.gnd, 1)),
    ];
    this.vertPot = [
      this.addElement(new ResistanceElement(this.vcc, this.vert, 1)),
      this.addElement(new ResistanceElement(this.vert, this.gnd, 1)),
    ];
    this.select = new BouncingContact(this, this.addElement(new ResistanceElement(this.sel, this.gnd, OPEN_RESISTANCE)), 17);
    this.applyPositions();
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'press') this.select.set(true);
    else if (action === 'release') this.select.set(false);
    else if (action === 'set' && value !== undefined && (key === 'x' || key === 'y')) {
      if (key === 'x') this.x = clamp(value, -1, 1);
      else this.y = clamp(value, -1, 1);
      this.applyPositions();
      this.sim.circuit.markElementDirty(this.horzPot[0]);
      this.sim.circuit.markElementDirty(this.vertPot[0]);
    }
  }

  getState(): PartState {
    return { x: this.x, y: this.y, pressed: this.select.closed };
  }

  protected onAttach(): void {
    this.sim.schedule(SEL_CHECK_DELAY, () => {
      const wired = this.sel.net.pins.some((p) => p.owner !== this);
      if (!wired || !this.sel.floating) return;
      this.sim.circuit.warn(
        `${this.id}:sel-floating`,
        t(
          `${this.id}: SEL pini boşta, joystick butonunda pull-up direnci yok.`,
          `${this.id}: SEL pin is floating; the joystick button has no pull-up resistor.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            'Joystick modülünün SEL (SW) ucunda pull-up yok: kartta pinMode(SEL_pini, INPUT_PULLUP) kullan; basılınca LOW okunur.',
            'The joystick module\'s SEL (SW) pin has no pull-up: use pinMode(SEL_pin, INPUT_PULLUP) on the board; it reads LOW when pressed.',
          ),
        },
      );
    });
  }

  private applyPositions(): void {
    const apply = ([upper, lower]: [ResistanceElement, ResistanceElement], position: number) => {
      upper.resistance = JOYSTICK_POT * (1 - position) + 0.5;
      lower.resistance = JOYSTICK_POT * position + 0.5;
    };
    apply(this.horzPot, 0.5 + 0.5 * this.x);
    apply(this.vertPot, 0.5 + 0.5 * this.y);
  }
}

/**
 * 4x4 membrane keypad: every key is an independent row-column contact (no diodes), so pressing three corners of a
 * rectangle also connects the fourth, as on the real matrix (ghosting). Key id is "row,column" (0-based).
 */
export class MembraneKeypad extends Part {
  readonly rows = [1, 2, 3, 4].map((n) => this.addPin(`R${n}`));
  readonly columns = [1, 2, 3, 4].map((n) => this.addPin(`C${n}`));
  // The Keypad library parks idle columns as plain inputs, which is normal for a matrix.
  readonly floatingInputsAllowed = true;
  private readonly contacts = new Map<string, BouncingContact>();

  constructor(id: string) {
    super(id, 'membrane-keypad');
    this.rows.forEach((row, r) =>
      this.columns.forEach((col, c) => {
        const element = this.addElement(new ResistanceElement(row, col, OPEN_RESISTANCE));
        this.contacts.set(`${r},${c}`, new BouncingContact(this, element, 3 + r * 4 + c));
      }),
    );
  }

  pressedKeys(): string[] {
    return [...this.contacts].filter(([, contact]) => contact.closed).map(([key]) => key);
  }

  handleInput(action: PartInputAction, _value?: number, key?: string): void {
    const contact = key ? this.contacts.get(key) : undefined;
    if (!contact) return;
    if (action === 'press') contact.set(true);
    else if (action === 'release') contact.set(false);
  }

  getState(): PartState {
    return { pressed: this.pressedKeys() };
  }
}

/**
 * Slide switch: pin 2 is the common terminal; value 0 connects 2 to 1, value 1 connects 2 to 3 (break-before-make).
 * Input: `value` 0 or 1.
 */
export class SlideSwitch extends Part {
  private readonly toFirst: BouncingContact;
  private readonly toThird: BouncingContact;
  private position: 0 | 1;

  constructor(id: string, value = 0) {
    super(id, 'slide-switch');
    const [p1, p2, p3] = ['1', '2', '3'].map((n) => this.addPin(n));
    this.toFirst = new BouncingContact(this, this.addElement(new ResistanceElement(p2, p1, OPEN_RESISTANCE)), 5);
    this.toThird = new BouncingContact(this, this.addElement(new ResistanceElement(p2, p3, OPEN_RESISTANCE)), 11);
    this.position = value ? 1 : 0;
    (this.position ? this.toThird : this.toFirst).preset(true);
  }

  get value(): number {
    return this.position;
  }

  handleInput(action: PartInputAction, value?: number): void {
    if (action !== 'value' || value === undefined) return;
    const next = value >= 0.5 ? 1 : 0;
    if (next === this.position) return;
    this.position = next;
    (next ? this.toFirst : this.toThird).set(false);
    (next ? this.toThird : this.toFirst).set(true);
  }

  getState(): PartState {
    return { value: this.position };
  }
}

/** 8-position DIP switch: switch n joins pin "na" to pin "nb"; ON = closed. Input: `set` key "1".."8" with 0/1. */
export class DipSwitch8 extends Part {
  private readonly contacts: BouncingContact[] = [];

  constructor(id: string, initial = 0) {
    super(id, 'dip-switch-8');
    for (let n = 1; n <= 8; n++) {
      const element = this.addElement(new ResistanceElement(this.addPin(`${n}a`), this.addPin(`${n}b`), OPEN_RESISTANCE));
      const contact = new BouncingContact(this, element, 40 + n);
      contact.preset(!!(initial & (1 << (n - 1))));
      this.contacts.push(contact);
    }
  }

  get mask(): number {
    return this.contacts.reduce((m, c, i) => m | (c.closed ? 1 << i : 0), 0);
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    const index = Number(key) - 1;
    if (action !== 'set' || value === undefined || !(index >= 0 && index < 8)) return;
    this.contacts[index].set(value >= 0.5);
  }

  getState(): PartState {
    return { values: this.contacts.map((c) => (c.closed ? 1 : 0)) };
  }
}
