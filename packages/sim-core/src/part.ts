import { CircuitElement, Pin, PinOwner } from './circuit';
import type { Simulation } from './simulation';

export type PartState = Record<string, unknown>;

export type PartInputAction = 'press' | 'release' | 'value' | 'set' | 'text';

/** Anything that can be placed in a circuit: modules, passive components and boards. */
export abstract class Part implements PinOwner {
  readonly pins = new Map<string, Pin>();
  readonly elements: CircuitElement[] = [];
  /** Ideal internal connections between two of this part's pins (breadboard strips); wired in by `Simulation.addPart`. */
  readonly links: [Pin, Pin][] = [];
  /** Canvas position in px (1 px = 1 cm); set by `buildSimulation`, used for radio distances. */
  canvasPosition = { x: 0, y: 0 };
  private simulation: Simulation | null = null;
  private readonly attachHooks: (() => void)[] = [];

  constructor(
    readonly id: string,
    readonly type: string,
  ) {}

  get sim(): Simulation {
    if (!this.simulation) throw new Error(`Part ${this.id} is not attached to a simulation`);
    return this.simulation;
  }

  pin(name: string): Pin {
    const pin = this.pins.get(name);
    if (!pin) throw new Error(`Part ${this.id} (${this.type}) has no pin "${name}"`);
    return pin;
  }

  /** @internal called by Simulation.addPart */
  attach(sim: Simulation): void {
    this.simulation = sim;
    this.onAttach();
    for (const hook of this.attachHooks) hook();
  }

  /** Runs `hook` once the part is attached (now, if it already is); lets helpers wired in constructors reach `sim`. */
  whenAttached(hook: () => void): void {
    if (this.simulation) hook();
    else this.attachHooks.push(hook);
  }

  /** Snapshot used by the UI to render the part. */
  getState(): PartState {
    return {};
  }

  /**
   * User interaction from the UI: `press`/`release` (buttons, motion), `value` (knobs, 0..1) or
   * `set` (a live property such as distance or temperature, identified by `key`) or `text` (a string for `key`).
   */
  handleInput(_action: PartInputAction, _value?: number, _key?: string, _text?: string): void {}

  protected onAttach(): void {}

  protected addPin(name: string): Pin {
    const pin = new Pin(this, name);
    this.pins.set(name, pin);
    return pin;
  }

  protected link(a: Pin, b: Pin): void {
    this.links.push([a, b]);
  }

  protected addElement<T extends CircuitElement>(element: T): T {
    this.elements.push(element);
    return element;
  }
}
