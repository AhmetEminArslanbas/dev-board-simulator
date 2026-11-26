import { Part, PartInputAction, PartState, Pin, RadioFrame, RadioNode, mulberry32, ms, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

export const RF433_FREQ_MHZ = 433.92;
const MIN_SUPPLY = 2.5;
/**
 * Weakest carrier the receiver slices into clean data: datasheet sensitivity (-105 dBm) plus ~20 dB for the OOK data
 * slicer. With the transmitter below this gives about 100 m in the open, the range these modules reach in practice.
 */
const RX_THRESHOLD_DBM = -85;
/** Loss of the short, unmatched wire antenna on both cheap modules, folded into the transmit power. */
const ANTENNA_LOSS_DB = 20;
const DATA_HIGH_VOLTAGE = 1.5;
/** Delay between the carrier edge and the data edge (detector and comparator). */
const EDGE_DELAY = us(100);
/** The receiver raises its gain and outputs noise once the carrier was absent this long (OOK gaps are shorter). */
const AGC_HOLD = ms(20);
const NOISE_MIN = us(50);
const NOISE_MAX = us(800);
const OUTPUT_RESISTANCE = 300;

function supplyOf(vcc: Pin, gnd: Pin): number {
  const v = vcc.voltage - (gnd.voltage || 0);
  return hasSource(vcc) && !gnd.floating && !Number.isNaN(v) && (gnd.voltage || 0) < 0.8 ? v : 0;
}

abstract class Rf433Node extends Part implements RadioNode {
  extraDistanceM: number;
  readonly rxSensitivityDbm = RX_THRESHOLD_DBM;
  readonly gnd = this.addPin('GND');
  readonly vcc = this.addPin('VCC');
  readonly data = this.addPin('DATA');

  protected constructor(id: string, type: string, extraDistance: number) {
    super(id, type);
    this.extraDistanceM = extraDistance;
    watchSupply(this, this.vcc, this.gnd, { name: t('433 MHz modülü', '433 MHz module'), max: Infinity, current: 0.004 });
  }

  protected get supply(): number {
    return supplyOf(this.vcc, this.gnd);
  }

  get powered(): boolean {
    return this.supply > MIN_SUPPLY;
  }

  canReceive(_frame: RadioFrame): boolean {
    return false;
  }

  receive(): void {}

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'extraDistance' && value !== undefined) {
      this.extraDistanceM = Math.min(2000, Math.max(0, value));
    }
  }
}

/**
 * FS1000A 433.92 MHz ASK transmitter: the carrier is on while DATA is HIGH (3-12 V supply, more power at higher
 * voltage). The radiated power is the module's conducted power minus the antenna loss.
 * Edges are forwarded to the radio medium as they happen (`RadioMedium.setCarrier`).
 */
export class Rf433Tx extends Rf433Node {
  private carrierPower: number | null = null;

  constructor(id: string, extraDistance = 0) {
    super(id, 'rf433-tx', extraDistance);
    this.data.onChange(() => this.update());
    this.vcc.onChange(() => this.update());
    this.gnd.onChange(() => this.update());
  }

  protected onAttach(): void {
    this.sim.radio.register(this);
    this.sim.schedule(0, () => this.update());
  }

  private get txPowerDbm(): number {
    const conducted = Math.min(16, 4 + 3 * (this.supply - 3));
    return conducted - ANTENNA_LOSS_DB;
  }

  private update(): void {
    const dataHigh = this.data.voltage > DATA_HIGH_VOLTAGE;
    if (dataHigh && !this.powered) warnUnpowered(this, t('433 MHz vericinin', '433 MHz transmitter'), 'VCC', '5V');
    const power = this.powered && dataHigh ? this.txPowerDbm : null;
    if (power === this.carrierPower) return;
    this.carrierPower = power;
    this.sim.radio.setCarrier(this, power === null ? null : { freqMHz: RF433_FREQ_MHZ, txPowerDbm: power });
  }

  getState(): PartState {
    return { powered: this.powered, transmitting: this.carrierPower !== null, txPowerDbm: this.carrierPower, extraDistance: this.extraDistanceM };
  }
}

/**
 * XY-MK-5V 433.92 MHz superheterodyne receiver. DATA follows the carrier of every transmitter above the data slicer
 * threshold with a short delay; with no carrier for longer than the AGC hold time the output becomes random noise
 * pulses, like the real module. Not modelled: two transmitters with different power (the strongest decides), the
 * second DATA pin of the module (both are the same signal).
 */
export class Rf433Rx extends Rf433Node {
  private strong = false;
  private output = false;
  private noiseActive = false;
  private noiseEpoch = 0;
  private wasPowered = false;
  private readonly random: () => number;

  constructor(id: string, extraDistance = 0) {
    super(id, 'rf433-rx', extraDistance);
    this.random = mulberry32(id.split('').reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x01000193), 0x811c9dc5));
    this.vcc.onChange(() => this.onSupplyChange());
    this.gnd.onChange(() => this.onSupplyChange());
  }

  protected onAttach(): void {
    this.sim.radio.register(this);
    this.sim.schedule(0, () => this.onSupplyChange());
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t('433 MHz alıcının', '433 MHz receiver'), 'VCC', '5V');
    });
  }

  private onSupplyChange(): void {
    if (this.powered && !this.wasPowered) {
      this.wasPowered = true;
      this.strong = false;
      this.carrierChanged();
      this.setOutput(false);
    } else if (!this.powered && this.wasPowered) {
      this.wasPowered = false;
      this.noiseEpoch++;
      this.noiseActive = false;
      this.output = false;
      this.data.release();
    }
  }

  carrierChanged(): void {
    if (!this.powered) return;
    const strong = this.sim.radio.carrierDbm(this, RF433_FREQ_MHZ) >= RX_THRESHOLD_DBM;
    if (strong === this.strong) return;
    this.strong = strong;
    this.sim.schedule(EDGE_DELAY, () => this.setOutput(strong));
  }

  private setOutput(level: boolean): void {
    if (!this.powered) return;
    this.noiseEpoch++;
    this.noiseActive = false;
    this.output = level;
    this.data.drive(level ? this.supply : 0, OUTPUT_RESISTANCE);
    if (!level) {
      const epoch = this.noiseEpoch;
      this.sim.schedule(AGC_HOLD, () => this.noisePulse(epoch, true));
    }
  }

  /** Random pulses until a carrier shows up (which bumps the epoch). */
  private noisePulse(epoch: number, high: boolean): void {
    if (epoch !== this.noiseEpoch || !this.powered) return;
    this.noiseActive = true;
    this.output = high;
    this.data.drive(high ? this.supply : 0, OUTPUT_RESISTANCE);
    const width = NOISE_MIN + this.random() * (NOISE_MAX - NOISE_MIN);
    this.sim.schedule(width, () => this.noisePulse(epoch, !high));
  }

  getState(): PartState {
    const dbm = this.sim.radio.carrierDbm(this, RF433_FREQ_MHZ);
    return {
      powered: this.powered,
      signal: this.strong,
      output: this.output,
      noise: this.noiseActive,
      carrierDbm: Number.isFinite(dbm) ? dbm : null,
      extraDistance: this.extraDistanceM,
    };
  }
}
