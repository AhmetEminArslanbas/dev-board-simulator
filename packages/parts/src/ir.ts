import { Part, PartInputAction, PartState, RADIO_PX_PER_METER, ms, t, us } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';

const MIN_SUPPLY = 3;
const POWER_CHECK_DELAY = ms(10);
const OUTPUT_RESISTANCE = 1_000;
/** Typical TV-remote range with a TSOP-style receiver. */
const IR_RANGE_M = 8;

const NEC_UNIT = us(562.5);
const NEC_REPEAT_PERIOD = ms(108);
const REMOTE_ADDRESS = 0x00;

/** Alternating durations in ns, starting with a mark (demodulated output LOW) and ending with a mark. */
export type IrPulses = number[];

/** NEC frame: 9 ms lead mark, 4.5 ms space, address, ~address, command, ~command (LSB first), final mark. */
export function necFrame(address: number, command: number): IrPulses {
  const pulses: IrPulses = [16 * NEC_UNIT, 8 * NEC_UNIT];
  for (const byte of [address, ~address & 0xff, command, ~command & 0xff]) {
    for (let bit = 0; bit < 8; bit++) pulses.push(NEC_UNIT, (byte >> bit) & 1 ? 3 * NEC_UNIT : NEC_UNIT);
  }
  pulses.push(NEC_UNIT);
  return pulses;
}

/** NEC repeat code sent while a key stays pressed: 9 ms mark, 2.25 ms space, final mark. */
export const necRepeat = (): IrPulses => [16 * NEC_UNIT, 4 * NEC_UNIT, NEC_UNIT];

/**
 * 38 kHz IR receiver module (TSOP-style, 3 pins). It outputs the already demodulated signal: DAT idles HIGH and is
 * pulled LOW while a burst is present. Line of sight is not modelled, only the distance to the remote.
 */
export class IrReceiver extends Part {
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('VCC');
  readonly dat = this.addPin('DAT');
  private low = false;
  private busyUntil = 0;
  private frames = 0;

  constructor(id: string) {
    super(id, 'ir-receiver');
    watchSupply(this, this.vcc, this.gnd, { name: t('IR alıcı', 'IR receiver'), max: 6, current: 0.0015 });
    this.vcc.onChange(() => this.updateOutput());
  }

  private get powered(): boolean {
    const v = this.vcc.voltage - this.gnd.voltage;
    return !Number.isNaN(v) && v >= MIN_SUPPLY;
  }

  /** Bursts (frames or repeat codes) that reached this receiver while it was powered. */
  get received(): number {
    return this.frames;
  }

  play(pulses: IrPulses): void {
    if (!this.powered) return;
    this.frames++;
    let t = Math.max(this.sim.now, this.busyUntil);
    pulses.forEach((duration, i) => {
      this.sim.scheduleAt(t, () => this.setLow(i % 2 === 0));
      t += duration;
    });
    this.sim.scheduleAt(t, () => this.setLow(false));
    this.busyUntil = t;
  }

  getState(): PartState {
    return { powered: this.powered, active: this.low };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.updateOutput());
    this.sim.schedule(POWER_CHECK_DELAY, () => {
      if (!this.powered) warnUnpowered(this, t('IR alıcının', 'IR receiver'));
    });
  }

  private setLow(low: boolean): void {
    this.low = low;
    this.updateOutput();
  }

  private updateOutput(): void {
    if (!this.powered) this.dat.release();
    else this.dat.drive(this.low ? 0 : this.vcc.voltage, OUTPUT_RESISTANCE);
  }
}

/**
 * IR remote (Wokwi's 21-key remote): no pins, it transmits to every IrReceiver within 8 m of its canvas position.
 * `press` with `value` = NEC command code (address 0x00); holding the key sends repeat codes every 108 ms.
 */
export class IrRemote extends Part {
  private held: number | null = null;
  private sequence = 0;

  constructor(id: string) {
    super(id, 'ir-remote');
  }

  handleInput(action: PartInputAction, value?: number): void {
    if (action === 'press' && value !== undefined) this.pressKey(value & 0xff);
    else if (action === 'release') this.held = null;
  }

  getState(): PartState {
    return { held: this.held };
  }

  private pressKey(command: number): void {
    this.held = command;
    const token = ++this.sequence;
    this.transmit(necFrame(REMOTE_ADDRESS, command));
    const repeat = () => {
      if (this.held === null || token !== this.sequence) return;
      this.transmit(necRepeat());
      this.sim.schedule(NEC_REPEAT_PERIOD, repeat);
    };
    this.sim.schedule(NEC_REPEAT_PERIOD, repeat);
  }

  private transmit(pulses: IrPulses): void {
    for (const part of this.sim.parts.values()) {
      if (!(part instanceof IrReceiver)) continue;
      const distanceM = Math.hypot(part.canvasPosition.x - this.canvasPosition.x, part.canvasPosition.y - this.canvasPosition.y) / RADIO_PX_PER_METER;
      if (distanceM <= IR_RANGE_M) part.play(pulses);
    }
  }
}
