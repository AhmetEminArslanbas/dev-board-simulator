/**
 * DC circuit model.
 *
 * Every pin belongs to exactly one net. Pins may carry a Thevenin source (voltage + series resistance):
 * MCU outputs, internal pull-ups and power rails are all expressed that way. Elements (resistors, switches,
 * LEDs, potentiometers...) connect nets with conductances. Nets linked by elements form a "component" that is
 * solved with nodal analysis whenever something inside it changes. A single-net component without elements
 * (the common case for digital signal lines) is solved in O(pins).
 */

import { t } from './i18n';

export const MCU_OUTPUT_RESISTANCE = 40; // ohms, ATmega328P: VOH ~4.2V @ 20mA
export const RAIL_RESISTANCE = 0.05;
const CONNECTED_G = 1e-9; // below this a conductance is treated as "open" for floating detection
const MAX_NONLINEAR_ITERATIONS = 25;
const MAX_FLUSH_ITERATIONS = 10_000;
const SHORT_SOURCE_RESISTANCE = 0.5; // board rails (5V/GND 0.05 ohm, 3.3V 0.5 ohm); driver outputs (1 ohm) check their own limits
const SHORT_CURRENT = 1;

export type PinListener = (pin: Pin) => void;

/** Bus models link devices by net; without a common GND the bytes must not get through. */
export function sameGround(a: Pin, b: Pin): boolean {
  return !a.circuit || a.circuit.sameGround(a, b);
}

export interface Thevenin {
  voltage: number;
  resistance: number;
}

export interface PinOwner {
  readonly id: string;
  /** Passive switch matrices leave their lines floating by design; a board does not report floating inputs wired only to them. */
  readonly floatingInputsAllowed?: boolean;
  /** Logic high level (V) of a GPIO pin of this owner; undefined for supply and passive pins. */
  logicLevel?(pin: Pin): number | undefined;
}

export class Pin {
  net!: Net;
  circuit: Circuit | null = null;
  private source: Thevenin | null = null;
  /** Ground group (independent supply with its own GND); -1 when the pin is not tied to any supply. */
  group = -1;
  /** Components holding the owner's other pins (its own supply/ground lives there). */
  elsewhere: Component[] = [];
  private readonly listeners = new Set<PinListener>();
  private readonly traceListeners = new Set<PinListener>();
  private traceOverride: number | null = null;

  constructor(
    readonly owner: PinOwner,
    readonly name: string,
  ) {}

  get id(): string {
    return `${this.owner.id}.${this.name}`;
  }

  get thevenin(): Thevenin | null {
    return this.source;
  }

  /** Net voltage, NaN when the net is floating. */
  get voltage(): number {
    const net = this.net;
    if (!net) return this.source ? this.source.voltage : Number.NaN;
    const view = net.groupVoltage;
    if (view !== null && this.group >= 0) {
      const v = view[this.group];
      if (v !== undefined) return v;
    }
    // A battery-only island has no level relative to this part's own ground: the pin just floats.
    if (net.component?.relative && this.elsewhere.some((c) => c !== net.component && !c.relative)) return Number.NaN;
    return net.voltage;
  }

  get floating(): boolean {
    return Number.isNaN(this.voltage);
  }

  /** Current (A) flowing out of this pin's source into the net; 0 when not driving. */
  get current(): number {
    if (!this.source || Number.isNaN(this.voltage)) return 0;
    return (this.source.voltage - this.voltage) / this.source.resistance;
  }

  drive(voltage: number, resistance = MCU_OUTPUT_RESISTANCE): void {
    const s = this.source;
    if (s && s.voltage === voltage && s.resistance === resistance) return;
    this.source = { voltage, resistance };
    this.circuit?.markNetDirty(this.net);
  }

  release(): void {
    if (!this.source) return;
    this.source = null;
    this.circuit?.markNetDirty(this.net);
  }

  /** Digital level with CMOS thresholds relative to vcc; floating/undefined levels return `fallback`. */
  isHigh(vcc = 5, fallback = false): boolean {
    const v = this.voltage;
    if (Number.isNaN(v)) return fallback;
    if (v >= 0.6 * vcc) return true;
    if (v <= 0.3 * vcc) return false;
    return fallback;
  }

  onChange(listener: PinListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Voltage as an instrument sees it: bus waveforms synthesised for the probe override the net voltage. */
  get traceVoltage(): number {
    return this.traceOverride ?? this.voltage;
  }

  /** True while a probe watches this pin (bus models only synthesise wire-level edges then). */
  get traced(): boolean {
    return this.traceListeners.size > 0;
  }

  /** Like onChange, but also fires for synthetic edges; read `traceVoltage` inside. */
  onTrace(listener: PinListener): () => void {
    this.traceListeners.add(listener);
    return () => this.traceListeners.delete(listener);
  }

  /** Sets (or with null clears) the probe-only voltage; never touches the net. */
  setTrace(voltage: number | null): void {
    if (voltage === this.traceOverride) return;
    this.traceOverride = voltage;
    for (const listener of this.traceListeners) listener(this);
  }

  /** @internal */
  notify(): void {
    for (const listener of this.listeners) listener(this);
    if (this.traceOverride === null) for (const listener of this.traceListeners) listener(this);
  }
}

export class Net {
  voltage = Number.NaN;
  /**
   * Set only when the net's component holds several ground groups (supplies whose GNDs are not tied together):
   * the voltage each group sees using only its own sources, since current has no return path to the others.
   */
  groupVoltage: number[] | null = null;
  /** Counts bus transfers (I2C/SPI bytes, UART edges); the UI only compares it between frames. */
  activity = 0;
  readonly pins: Pin[] = [];
  component!: Component;

  constructor(readonly index: number) {}

  get floating(): boolean {
    return Number.isNaN(this.voltage);
  }

  get name(): string {
    return this.pins.map((p) => p.id).join(' | ');
  }
}

export interface Stamper {
  /** Conductance (S) between the nets of two pins. */
  conductance(a: Pin, b: Pin, g: number): void;
  /** Constant current (A) flowing from pin `from` through the element into pin `to`. */
  current(from: Pin, to: Pin, amps: number): void;
}

export interface CircuitElement {
  readonly pins: readonly Pin[];
  stamp(s: Stamper): void;
  /** For nonlinear elements: adjust internal state from the latest solution; true means re-solve. */
  updateNonlinear?(): boolean;
  /** Called after the component containing this element has a final solution. */
  onSolved?(): void;
  /** Floating sources (batteries): this pin is taken as 0 V when nothing else in the component sets a reference. */
  readonly reference?: Pin;
}

export class Component {
  readonly nets: Net[] = [];
  readonly elements: CircuitElement[] = [];
  /** Ground groups present in this component; null when there is at most one (the normal case). */
  groups: number[] | null = null;
  /** Solved only against a battery terminal taken as 0 V: levels are relative, not tied to any ground. */
  relative = false;
}

export type DiagnosticLevel = 'info' | 'warning' | 'error';

export interface Diagnostic {
  key: string;
  level: DiagnosticLevel;
  message: string;
  time: number;
  /** What to do about it. */
  hint?: string;
  /** Part to highlight / select when the user clicks the diagnostic. */
  partId?: string;
}

export type DiagnosticExtra = Pick<Diagnostic, 'hint' | 'partId'>;

/**
 * A module's own supply consumption (MCU, radio, backlight...). Bookkeeping only: it is not stamped into the solver,
 * because a VCC–GND element would merge every rail, bus and LED circuit into one huge component. Instead the draw is
 * reported on the module's VCC/GND pins and on the source pins (board rails, driven GPIOs, batteries) feeding them.
 */
export interface SupplyLoad {
  readonly vcc: Pin;
  readonly gnd: Pin;
  /** Typical draw (A) while powered. */
  readonly amps: number | (() => number);
  /** Below this VCC–GND voltage the module is off and draws nothing (default 2 V). */
  readonly minVolts?: number;
}

/** Sources stiffer than this count as a supply for module loads (rails, GPIO outputs); pull-ups do not. */
const SUPPLY_SOURCE_MAX_RESISTANCE = 1_000;

export class Circuit {
  private readonly pins: Pin[] = [];
  private readonly elements: CircuitElement[] = [];
  private readonly supplyLoads: SupplyLoad[] = [];
  /** Terminals of floating sources (batteries), rebuilt with the topology. */
  private sourceTerminals = new Set<Pin>();
  private readonly wires: [Pin, Pin][] = [];
  private nets: Net[] = [];
  private topologyDirty = true;
  private readonly dirty = new Set<Component>();
  private flushing = false;
  private readonly diagnostics = new Map<string, Diagnostic>();
  diagnosticListener: ((d: Diagnostic) => void) | null = null;
  /** Supplies the current simulation time for diagnostics. */
  clock: () => number = () => 0;

  addPin(pin: Pin): void {
    pin.circuit = this;
    this.pins.push(pin);
    this.topologyDirty = true;
  }

  /**
   * Current (A) leaving the pin's part through `pin` into its net: the pin's own driver output minus what the
   * part's elements (resistor, LED, motor...) draw there. Negative = flowing into the part.
   */
  pinCurrent(pin: Pin): number {
    let amps = pin.current + this.supplyLoadCurrent(pin);
    const comp = pin.net?.component;
    if (!comp) return amps;
    const recorder: Stamper = {
      conductance: (a, b, g) => {
        if (a === b) return;
        if (a === pin) amps -= g * (a.voltage - b.voltage);
        else if (b === pin) amps -= g * (b.voltage - a.voltage);
      },
      current: (from, to, i) => {
        if (from === to) return;
        if (from === pin) amps -= i;
        else if (to === pin) amps += i;
      },
    };
    for (const el of comp.elements) if (el.pins.includes(pin)) el.stamp(recorder);
    return Number.isFinite(amps) ? amps : 0;
  }

  addSupplyLoad(load: SupplyLoad): void {
    this.supplyLoads.push(load);
  }

  /** Current (A) a module draws from its supply right now; 0 while unpowered or fed only through weak paths. */
  supplyDraw(load: SupplyLoad): number {
    const v = load.vcc.voltage - load.gnd.voltage;
    if (!(v >= (load.minVolts ?? 2)) || !this.isSupplied(load.vcc.net)) return 0;
    const amps = typeof load.amps === 'function' ? load.amps() : load.amps;
    return Number.isFinite(amps) && amps > 0 ? amps : 0;
  }

  /** Sum of the currents the sources on `net` deliver into it (A); negative on a ground rail. */
  netSupplyCurrent(net: Net): number {
    let amps = 0;
    for (const p of net.pins) if (this.sourceWeight(p) > 0) amps += this.pinCurrent(p);
    return amps;
  }

  private isSupplied(net: Net | undefined): boolean {
    return !!net && net.pins.some((p) => this.sourceWeight(p) > 0);
  }

  /** Share of a net's module loads a source pin carries (conductance); 0 for non-sources. */
  private sourceWeight(pin: Pin): number {
    const t = pin.thevenin;
    if (t && t.resistance <= SUPPLY_SOURCE_MAX_RESISTANCE) return 1 / Math.max(t.resistance, 1e-3);
    this.ensureTopology();
    return this.sourceTerminals.has(pin) ? 1 : 0;
  }

  /** Module supply draw seen at `pin`: into a module's VCC, out of its GND, and delivered by the feeding sources. */
  private supplyLoadCurrent(pin: Pin): number {
    if (this.supplyLoads.length === 0 || !pin.net) return 0;
    let amps = 0;
    let netLoad = 0;
    for (const load of this.supplyLoads) {
      const onVcc = load.vcc.net === pin.net;
      const onGnd = load.gnd.net === pin.net;
      if (!onVcc && !onGnd) continue;
      const draw = this.supplyDraw(load);
      if (draw === 0) continue;
      if (load.vcc === pin) amps -= draw;
      if (load.gnd === pin) amps += draw;
      if (onVcc) netLoad += draw;
      if (onGnd) netLoad -= draw;
    }
    const weight = this.sourceWeight(pin);
    if (netLoad !== 0 && weight > 0) {
      let total = 0;
      for (const p of pin.net.pins) total += this.sourceWeight(p);
      amps += (netLoad * weight) / total;
    }
    return amps;
  }

  addElement(element: CircuitElement): void {
    this.elements.push(element);
    this.topologyDirty = true;
  }

  connect(a: Pin, b: Pin): void {
    this.wires.push([a, b]);
    this.topologyDirty = true;
  }

  disconnect(a: Pin, b: Pin): void {
    const i = this.wires.findIndex(([x, y]) => (x === a && y === b) || (x === b && y === a));
    if (i >= 0) {
      this.wires.splice(i, 1);
      this.topologyDirty = true;
    }
  }

  getNets(): readonly Net[] {
    this.ensureTopology();
    return this.nets;
  }

  /** Builds nets/components (if needed) and solves everything. */
  build(): void {
    this.ensureTopology();
    this.flush();
  }

  markNetDirty(net: Net | undefined): void {
    if (this.topologyDirty || !net) {
      this.flush();
      return;
    }
    this.dirty.add(net.component);
    this.flush();
  }

  markElementDirty(element: CircuitElement): void {
    const net = element.pins[0]?.net;
    this.markNetDirty(net);
  }

  warn(key: string, message: string, level: DiagnosticLevel = 'warning', extra: DiagnosticExtra = {}): void {
    if (this.diagnostics.has(key)) return;
    const d: Diagnostic = { key, level, message, time: this.clock(), ...extra };
    this.diagnostics.set(key, d);
    this.diagnosticListener?.(d);
  }

  getDiagnostics(): Diagnostic[] {
    return [...this.diagnostics.values()];
  }

  /** Rails are near-ideal sources: amps flowing out of one means a short (e.g. 5V wired straight to GND). */
  private checkShorts(comp: Component): void {
    const rails = comp.nets.flatMap((net) =>
      net.pins.filter((p) => p.thevenin && p.thevenin.resistance <= SHORT_SOURCE_RESISTANCE),
    );
    for (const pin of rails) {
      const amps = Math.abs(pin.current);
      if (amps <= SHORT_CURRENT) continue;
      const other = rails.find((p) => p.thevenin!.voltage !== pin.thevenin!.voltage);
      const between = other
        ? t(
            `${pin.id} (${pin.thevenin!.voltage} V) ile ${other.id} (${other.thevenin!.voltage} V) arasında`,
            `between ${pin.id} (${pin.thevenin!.voltage} V) and ${other.id} (${other.thevenin!.voltage} V)`,
          )
        : t(`${pin.id} üzerinden`, `through ${pin.id}`);
      this.warn(
        `short:${[pin.id, other?.id].sort().join('|')}`,
        t(`Kısa devre: ${between} ${amps.toFixed(1)} A akıyor.`, `Short circuit: ${amps.toFixed(1)} A flowing ${between}.`),
        'error',
        {
          partId: pin.owner.id,
          hint: t(
            'Besleme hatları doğrudan ya da çok küçük bir dirençle birbirine bağlı. Gerçek kartta USB sigortası (500 mA) atar, ' +
              'kart kapanır ya da regülatör ısınır. Kırmızı 5V/3.3V telini ve siyah GND telini kontrol edip aradaki teli sil.',
            'Supply rails are connected directly or through a very small resistance. On a real board the USB fuse (500 mA) trips, ' +
              'the board shuts down, or the regulator overheats. Check the red 5V/3.3V wire and black GND wire and remove the shorting wire.',
          ),
        },
      );
    }
  }

  private ensureTopology(): void {
    if (!this.topologyDirty) return;
    this.topologyDirty = false;
    this.rebuild();
  }

  private rebuild(): void {
    const index = new Map<Pin, number>();
    this.pins.forEach((p, i) => index.set(p, i));
    const parent = this.pins.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (const [a, b] of this.wires) {
      const ia = index.get(a);
      const ib = index.get(b);
      if (ia === undefined || ib === undefined) throw new Error(`Wire uses unregistered pin ${a.id} / ${b.id}`);
      parent[find(ia)] = find(ib);
    }

    const netByRoot = new Map<number, Net>();
    this.nets = [];
    this.pins.forEach((pin, i) => {
      const root = find(i);
      let net = netByRoot.get(root);
      if (!net) {
        net = new Net(this.nets.length);
        netByRoot.set(root, net);
        this.nets.push(net);
      }
      net.pins.push(pin);
      pin.net = net;
    });

    // Components: nets joined by elements.
    const netParent = this.nets.map((_, i) => i);
    const findNet = (i: number): number => {
      while (netParent[i] !== i) {
        netParent[i] = netParent[netParent[i]];
        i = netParent[i];
      }
      return i;
    };
    for (const el of this.elements) {
      for (let k = 1; k < el.pins.length; k++) {
        netParent[findNet(el.pins[k].net.index)] = findNet(el.pins[0].net.index);
      }
    }
    const compByRoot = new Map<number, Component>();
    for (const net of this.nets) {
      const root = findNet(net.index);
      let comp = compByRoot.get(root);
      if (!comp) {
        comp = new Component();
        compByRoot.set(root, comp);
      }
      comp.nets.push(net);
      net.component = comp;
    }
    for (const el of this.elements) el.pins[0].net.component.elements.push(el);
    this.sourceTerminals = new Set(this.elements.filter((el) => el.reference).flatMap((el) => el.pins));
    const compsByOwner = new Map<PinOwner, Set<Component>>();
    for (const pin of this.pins) {
      const set = compsByOwner.get(pin.owner) ?? new Set<Component>();
      set.add(pin.net.component);
      compsByOwner.set(pin.owner, set);
    }
    for (const pin of this.pins) pin.elsewhere = [...compsByOwner.get(pin.owner)!].filter((c) => c !== pin.net.component);
    this.assignGroundGroups([...compByRoot.values()]);

    this.dirty.clear();
    for (const comp of compByRoot.values()) this.dirty.add(comp);
  }

  /** True when both pins can exchange signals: same ground group, or either one not tied to any supply. */
  sameGround(a: Pin, b: Pin): boolean {
    this.ensureTopology();
    return a.group < 0 || b.group < 0 || a.group === b.group;
  }

  /**
   * Every owner with a 0 V rail pin (a board's GND) is an independent supply. Supplies whose GND pins share a
   * component form one ground group. Other parts join the group whose GND (else other rail) shares a net with them.
   */
  private assignGroundGroups(components: Component[]): void {
    const supplies: PinOwner[] = [];
    for (const pin of this.pins) if (isGroundRail(pin) && !supplies.includes(pin.owner)) supplies.push(pin.owner);
    for (const pin of this.pins) pin.group = supplies.length === 1 ? 0 : -1;
    for (const comp of components) comp.groups = null;
    for (const net of this.nets) net.groupVoltage = null;
    if (supplies.length < 2) return;

    const parent = supplies.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const compSupply = new Map<Component, number>();
    for (const pin of this.pins) {
      if (!isGroundRail(pin)) continue;
      const s = supplies.indexOf(pin.owner);
      const seen = compSupply.get(pin.net.component);
      if (seen === undefined) compSupply.set(pin.net.component, s);
      else parent[find(s)] = find(seen);
    }
    const groupOf = new Map<PinOwner, number>();
    const roots: number[] = [];
    supplies.forEach((owner, i) => {
      const r = find(i);
      if (!roots.includes(r)) roots.push(r);
      groupOf.set(owner, roots.indexOf(r));
    });
    if (roots.length < 2) {
      for (const pin of this.pins) pin.group = 0;
      return;
    }

    const pinsByOwner = new Map<PinOwner, Pin[]>();
    for (const pin of this.pins) {
      const list = pinsByOwner.get(pin.owner);
      if (list) list.push(pin);
      else pinsByOwner.set(pin.owner, [pin]);
    }
    for (const [owner, pins] of pinsByOwner) {
      let group = groupOf.get(owner);
      if (group === undefined) {
        const via = (test: (p: Pin) => boolean): number | undefined => {
          for (const pin of pins) {
            const hit = pin.net.pins.find((p) => p.owner !== owner && groupOf.has(p.owner) && test(p));
            if (hit) return groupOf.get(hit.owner);
          }
          return undefined;
        };
        group = via(isGroundRail) ?? via(isRail);
      }
      for (const pin of pins) pin.group = group ?? -1;
    }

    for (const comp of components) {
      const groups = new Set<number>();
      for (const net of comp.nets) for (const pin of net.pins) if (pin.group >= 0) groups.add(pin.group);
      if (groups.size < 2) continue;
      comp.groups = [...groups].sort((a, b) => a - b);
      this.warnSplitGround(comp, groupOf);
    }
  }

  private warnSplitGround(comp: Component, supplyGroup: Map<PinOwner, number>): void {
    const supplyOwners = (group: number): string[] => [
      ...new Set(
        comp.nets.flatMap((n) => n.pins.filter((p) => supplyGroup.get(p.owner) === group).map((p) => p.owner.id)),
      ),
    ];
    const sides = comp.groups!.map(supplyOwners).filter((ids) => ids.length > 0);
    if (sides.length < 2) return;
    const names = sides.map((ids) => ids.join(', '));
    const lines = comp.nets
      .filter((n) => new Set(n.pins.map((p) => p.group).filter((g) => g >= 0)).size > 1)
      .map((n) => n.pins.filter((p) => p.group >= 0).map((p) => p.id).join(' – '))
      .slice(0, 3);
    this.warn(
      `ground:${[...names].sort().join('|')}`,
      t(
        `GND ortak değil: ${names.join(' ile ')} arasında sinyal bağlantısı var ama GND'leri birbirine bağlı değil ` +
          `(${lines.join('; ')}). Akımın dönüş yolu olmadığı için bu hat çalışmaz.`,
        `Ground not shared: there is a signal connection between ${names.join(' and ')} but their GNDs are not connected ` +
          `(${lines.join('; ')}). Without a return path for current, this line will not work.`,
      ),
      'warning',
      {
        partId: sides[1][0],
        hint: t(
          "Ayrı beslenen iki devre arasında sinyal taşımak için GND pinlerini bir telle ortakla (bir kartın GND'sini " +
            "diğerinin GND'sine bağla). Seri haberleşmede TX→RX, RX←TX ve GND–GND telleri gerekir.",
          "To carry signals between two separately powered circuits, tie their GND pins together with a wire (connect one board's GND " +
            "to the other's GND). Serial communication requires TX→RX, RX←TX, and GND–GND wires.",
        ),
      },
    );
  }

  private flush(): void {
    if (this.flushing) return;
    this.flushing = true;
    try {
      let guard = 0;
      for (;;) {
        this.ensureTopology();
        const next = this.dirty.values().next();
        if (next.done) break;
        this.dirty.delete(next.value);
        if (++guard > MAX_FLUSH_ITERATIONS) {
          this.warn('oscillation', t('Devre kararlı bir duruma oturmuyor (salınım).', 'Circuit does not settle to a stable state (oscillation).'), 'error');
          this.dirty.clear();
          break;
        }
        const changed = solveComponent(next.value);
        this.checkShorts(next.value);
        for (const net of changed) for (const pin of net.pins) pin.notify();
      }
    } finally {
      this.flushing = false;
    }
  }
}

/** Solves a component; returns nets whose voltage (or floating state) changed. */
function solveComponent(comp: Component): Net[] {
  const previous = comp.nets.map((n) => n.voltage);
  const groups = comp.groups;
  comp.relative = false;
  const previousViews = groups ? comp.nets.map((n) => n.groupVoltage?.slice() ?? []) : null;
  if (comp.elements.length === 0 && comp.nets.length === 1) {
    solveSingleNet(comp.nets[0]);
    if (groups) solveGroupViews(comp, groups);
  } else {
    let iteration = 0;
    do {
      solveLinear(comp);
      if (groups) solveGroupViews(comp, groups);
    } while (
      comp.elements.some((e) => e.updateNonlinear?.() === true) &&
      ++iteration < MAX_NONLINEAR_ITERATIONS
    );
  }
  for (const el of comp.elements) el.onSolved?.();
  const changed: Net[] = [];
  comp.nets.forEach((net, i) => {
    const before = previous[i];
    const after = net.voltage;
    const viewChanged = !!groups && groups.some((g) => differs(previousViews![i][g], net.groupVoltage![g]));
    if (differs(before, after) || viewChanged) changed.push(net);
  });
  return changed;
}

function differs(before: number | undefined, after: number | undefined): boolean {
  if (before === undefined || after === undefined) return before !== after;
  const beforeNaN = Number.isNaN(before);
  const afterNaN = Number.isNaN(after);
  return beforeNaN !== afterNaN || (!afterNaN && Math.abs(before - after) > 1e-6);
}

const isRail = (p: Pin): boolean => !!p.thevenin && p.thevenin.resistance <= RAIL_RESISTANCE;
const isGroundRail = (p: Pin): boolean => isRail(p) && p.thevenin!.voltage === 0;

/** Each ground group sees the component through its own sources only (plus sources not tied to any supply). */
function solveGroupViews(comp: Component, groups: number[]): void {
  const primary = comp.nets.map((n) => n.voltage);
  const views = comp.nets.map(() => [] as number[]);
  const single = comp.elements.length === 0 && comp.nets.length === 1;
  for (const g of groups) {
    const include = (p: Pin): boolean => p.group < 0 || p.group === g;
    if (single) solveSingleNet(comp.nets[0], include);
    else solveLinear(comp, include);
    comp.nets.forEach((net, i) => (views[i][g] = net.voltage));
  }
  comp.nets.forEach((net, i) => {
    net.voltage = primary[i];
    net.groupVoltage = views[i];
  });
}

function solveSingleNet(net: Net, include?: (pin: Pin) => boolean): void {
  let g = 0;
  let i = 0;
  for (const pin of net.pins) {
    const s = pin.thevenin;
    if (!s || (include && !include(pin))) continue;
    g += 1 / s.resistance;
    i += s.voltage / s.resistance;
  }
  net.voltage = g > 0 ? i / g : Number.NaN;
}

function solveLinear(comp: Component, include?: (pin: Pin) => boolean): void {
  const nets = comp.nets;
  const n = nets.length;
  const local = new Map<Net, number>();
  nets.forEach((net, i) => local.set(net, i));

  const G: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const I = new Array<number>(n).fill(0);
  const hasSource = new Array<boolean>(n).fill(false);
  const adjacency: Set<number>[] = Array.from({ length: n }, () => new Set<number>());

  for (const net of nets) {
    const k = local.get(net)!;
    for (const pin of net.pins) {
      const s = pin.thevenin;
      if (!s || (include && !include(pin))) continue;
      G[k][k] += 1 / s.resistance;
      I[k] += s.voltage / s.resistance;
      hasSource[k] = true;
    }
  }

  const stamper: Stamper = {
    conductance(a, b, g) {
      const ia = local.get(a.net)!;
      const ib = local.get(b.net)!;
      if (ia === ib || g === 0) return;
      G[ia][ia] += g;
      G[ib][ib] += g;
      G[ia][ib] -= g;
      G[ib][ia] -= g;
      if (g > CONNECTED_G) {
        adjacency[ia].add(ib);
        adjacency[ib].add(ia);
      }
    },
    current(from, to, amps) {
      const ia = local.get(from.net)!;
      const ib = local.get(to.net)!;
      if (ia === ib) return;
      I[ia] -= amps;
      I[ib] += amps;
    },
  };
  for (const el of comp.elements) el.stamp(stamper);

  // A circuit built only from batteries has no absolute level: pick one battery terminal as ground.
  if (!hasSource.some(Boolean)) {
    const ref = comp.elements.find((el) => el.reference)?.reference;
    if (ref) {
      const k = local.get(ref.net)!;
      G[k][k] += 1;
      hasSource[k] = true;
      if (!include) comp.relative = true;
    }
  }

  // Nets with no conductive path to any source are floating.
  const reachable = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  hasSource.forEach((has, k) => {
    if (has) {
      reachable[k] = true;
      stack.push(k);
    }
  });
  while (stack.length) {
    const k = stack.pop()!;
    for (const j of adjacency[k]) {
      if (!reachable[j]) {
        reachable[j] = true;
        stack.push(j);
      }
    }
  }

  const active: number[] = [];
  reachable.forEach((r, k) => (r ? active.push(k) : (nets[k].voltage = Number.NaN)));
  if (!active.length) return;

  const m = active.length;
  const A = active.map((r) => active.map((c) => G[r][c]));
  const b = active.map((r) => I[r]);
  const x = gaussianSolve(A, b, m);
  active.forEach((k, i) => (nets[k].voltage = x[i]));
}

function gaussianSolve(A: number[][], b: number[], n: number): number[] {
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    if (Math.abs(A[pivot][col]) < 1e-15) continue;
    if (pivot !== col) {
      [A[pivot], A[col]] = [A[col], A[pivot]];
      [b[pivot], b[col]] = [b[col], b[pivot]];
    }
    for (let r = col + 1; r < n; r++) {
      const f = A[r][col] / A[col][col];
      if (f === 0) continue;
      for (let c = col; c < n; c++) A[r][c] -= f * A[col][c];
      b[r] -= f * b[col];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) sum -= A[r][c] * x[c];
    x[r] = Math.abs(A[r][r]) < 1e-15 ? 0 : sum / A[r][r];
  }
  return x;
}
