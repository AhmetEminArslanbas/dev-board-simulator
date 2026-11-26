import { Part, PartInputAction, PartState, ms, t } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const POWER_CHECK_DELAY = ms(10);
const MIN_SUPPLY = 3;

// GL5528: ~10 kΩ at 10 lux, gamma 0.7, about 1 MΩ in the dark.
const LDR_R10 = 10_000;
const LDR_GAMMA = 0.7;
const LDR_DARK = 1_000_000;
const LDR_BRIGHT = 100;
const MODULE_FIXED_RESISTOR = 10_000;
const DO_OUTPUT_RESISTANCE = 1_000;

const ldrResistance = (lux: number): number =>
  clamp(LDR_R10 * Math.pow(Math.max(lux, 0.001) / 10, -LDR_GAMMA), LDR_BRIGHT, LDR_DARK);

/**
 * LM393 photoresistor module. The 10 kΩ resistor sits between VCC and AO and the LDR between AO and GND, so AO
 * rises in the dark. The comparator (trimpot = `threshold`, a fraction of VCC) pulls DO high when AO is above
 * the threshold (dark) and low when it is below (bright); the DO LED on the board lights when DO is low.
 */
export class LdrModule extends Part {
  readonly vcc = this.addPin('VCC');
  readonly gnd = this.addPin('GND');
  readonly digital = this.addPin('DO');
  readonly analog = this.addPin('AO');
  private readonly ldr: ResistanceElement;

  constructor(
    id: string,
    public lux = 100,
    public threshold = 0.5,
  ) {
    super(id, 'ldr');
    watchSupply(this, this.vcc, this.gnd, { name: t('LDR modülü', 'LDR module'), max: Infinity, current: 0.003 });
    this.addElement(new ResistanceElement(this.vcc, this.analog, MODULE_FIXED_RESISTOR));
    this.ldr = this.addElement(new ResistanceElement(this.analog, this.gnd, ldrResistance(lux)));
    this.vcc.onChange(() => this.updateOutput());
  }

  private get powered(): boolean {
    const v = this.vcc.voltage - this.gnd.voltage;
    return !Number.isNaN(v) && v >= MIN_SUPPLY;
  }

  /** Fraction of VCC at AO, which is also what the comparator sees. */
  get analogRatio(): number {
    return this.ldr.resistance / (this.ldr.resistance + MODULE_FIXED_RESISTOR);
  }

  get dark(): boolean {
    return this.analogRatio > this.threshold;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'lux') {
      this.lux = clamp(value, 0, 100_000);
      this.ldr.resistance = ldrResistance(this.lux);
      this.sim.circuit.markElementDirty(this.ldr);
    } else if (key === 'threshold') {
      this.threshold = clamp(value, 0, 1);
    } else return;
    this.updateOutput();
  }

  getState(): PartState {
    return { lux: this.lux, threshold: this.threshold, powered: this.powered, doLow: this.powered && !this.dark };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.updateOutput());
    this.sim.schedule(POWER_CHECK_DELAY, () => {
      if (!this.powered) warnUnpowered(this, t('LDR modülünün', 'LDR module'));
    });
  }

  private updateOutput(): void {
    if (this.powered) this.digital.drive(this.dark ? this.vcc.voltage : 0, DO_OUTPUT_RESISTANCE);
    else this.digital.release();
  }
}

const NTC_R25 = 10_000;
const NTC_BETA = 3950;
const NTC_T25 = 298.15;
const KELVIN = 273.15;

const ntcResistance = (celsius: number): number => NTC_R25 * Math.exp(NTC_BETA * (1 / (celsius + KELVIN) - 1 / NTC_T25));

/**
 * NTC thermistor module (10 kΩ, B=3950) with a 10 kΩ series resistor VCC–OUT and the NTC OUT–GND, so
 * V(OUT)/VCC = Rntc/(Rntc+10k) and the usual `1/(log(1/(1023/analogRead - 1))/BETA + 1/298.15) - 273.15` works.
 */
export class NtcModule extends Part {
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('VCC');
  readonly out = this.addPin('OUT');
  private readonly ntc: ResistanceElement;

  constructor(
    id: string,
    public temperature = 24,
  ) {
    super(id, 'ntc');
    watchSupply(this, this.vcc, this.gnd, { name: t('NTC modülü', 'NTC module'), max: Infinity, current: 0.003 });
    this.addElement(new ResistanceElement(this.vcc, this.out, NTC_R25));
    this.ntc = this.addElement(new ResistanceElement(this.out, this.gnd, ntcResistance(temperature)));
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || key !== 'temperature' || value === undefined) return;
    this.temperature = clamp(value, -24, 80);
    this.ntc.resistance = ntcResistance(this.temperature);
    this.sim.circuit.markElementDirty(this.ntc);
  }

  getState(): PartState {
    return { temperature: this.temperature };
  }

  protected onAttach(): void {
    this.sim.schedule(POWER_CHECK_DELAY, () => {
      const v = this.vcc.voltage - this.gnd.voltage;
      if (Number.isNaN(v) || v < MIN_SUPPLY) warnUnpowered(this, t('NTC modülünün', 'NTC module'));
    });
  }
}
