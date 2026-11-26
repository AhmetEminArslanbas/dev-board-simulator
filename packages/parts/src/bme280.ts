import { PartInputAction, PartState, Pin, ScheduledEvent, ms, t } from '@sim/core';
import { I2cRegisterDevice } from './i2c-device';

export type BmeVariant = 'bmp280' | 'bme280';

const REG_CALIB_LO = 0x88;
const REG_H1 = 0xa1;
const REG_ID = 0xd0;
const REG_RESET = 0xe0;
const REG_CALIB_HUM = 0xe1;
const REG_CTRL_HUM = 0xf2;
const REG_STATUS = 0xf3;
const REG_CTRL_MEAS = 0xf4;
const REG_CONFIG = 0xf5;
const REG_DATA = 0xf7; // press[3] temp[3] hum[2]

const CHIP_ID: Record<BmeVariant, number> = { bmp280: 0x58, bme280: 0x60 };
const OVERSAMPLING = [0, 1, 2, 4, 8, 16, 16, 16];
const STANDBY_MS: Record<BmeVariant, number[]> = {
  bmp280: [0.5, 62.5, 125, 250, 500, 1000, 2000, 4000],
  bme280: [0.5, 62.5, 125, 250, 500, 1000, 10, 20],
};
const FILTER_COEFFICIENT = [1, 2, 4, 8, 16, 16, 16, 16];

/** Typical calibration set from the Bosch datasheets. */
const CAL = {
  T1: 27504, T2: 26435, T3: -1000,
  P1: 36477, P2: -10685, P3: 3024, P4: 2855, P5: 140, P6: -7, P7: 15500, P8: -14600, P9: 6000,
  H1: 75, H2: 370, H3: 0, H4: 312, H5: 50, H6: 30,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sar = (v: number, n: number) => Math.floor(v / 2 ** n); // arithmetic shift right

/** Bosch compensation formulas (integer versions from the datasheet), used forward to find the raw ADC values. */
function compensateTemperature(adcT: number): { tFine: number; centi: number } {
  const var1 = sar((sar(adcT, 3) - CAL.T1 * 2) * CAL.T2, 11);
  const d = sar(adcT, 4) - CAL.T1;
  const var2 = sar(sar(d * d, 12) * CAL.T3, 14);
  const tFine = var1 + var2;
  return { tFine, centi: sar(tFine * 5 + 128, 8) };
}

/** Pressure in Q24.8 Pa. */
function compensatePressure(adcP: number, tFine: number): number {
  const c = (n: number) => BigInt(n);
  let var1 = c(tFine) - 128000n;
  let var2 = var1 * var1 * c(CAL.P6);
  var2 += (var1 * c(CAL.P5)) << 17n;
  var2 += c(CAL.P4) << 35n;
  var1 = ((var1 * var1 * c(CAL.P3)) >> 8n) + ((var1 * c(CAL.P2)) << 12n);
  var1 = (((1n << 47n) + var1) * c(CAL.P1)) >> 33n;
  if (var1 === 0n) return 0;
  let p = 1048576n - c(adcP);
  p = (((p << 31n) - var2) * 3125n) / var1;
  var1 = (c(CAL.P9) * (p >> 13n) * (p >> 13n)) >> 25n;
  var2 = (c(CAL.P8) * p) >> 19n;
  p = ((p + var1 + var2) >> 8n) + (c(CAL.P7) << 4n);
  return Number(p);
}

/** Relative humidity in Q22.10 %RH. */
function compensateHumidity(adcH: number, tFine: number): number {
  const c = (n: number) => BigInt(n);
  let v = c(tFine) - 76800n;
  v =
    (((c(adcH) << 14n) - (c(CAL.H4) << 20n) - c(CAL.H5) * v + 16384n) >> 15n) *
    (((((((v * c(CAL.H6)) >> 10n) * (((v * c(CAL.H3)) >> 11n) + 32768n)) >> 10n) + 2097152n) * c(CAL.H2) + 8192n) >> 14n);
  v -= (((v >> 15n) * (v >> 15n)) >> 7n) * c(CAL.H1) >> 4n;
  if (v < 0n) v = 0n;
  if (v > 419430400n) v = 419430400n;
  return Number(v >> 12n);
}

/** Integer x in [lo, hi] whose monotonic f(x) is closest to target. */
function invert(f: (x: number) => number, lo: number, hi: number, target: number): number {
  const rising = f(hi) >= f(lo);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((f(mid) < target) === rising) lo = mid;
    else hi = mid;
  }
  return Math.abs(f(lo) - target) <= Math.abs(f(hi) - target) ? lo : hi;
}

export interface BmeRaw {
  adcT: number;
  adcP: number;
  adcH: number;
}

/** Raw ADC values that make the Bosch formulas return the given physical values. */
export function bmeRawFor(temperature: number, pressureHpa: number, humidity: number): BmeRaw {
  const adcT = invert((x) => compensateTemperature(x).centi, 0, 0xfffff, Math.round(temperature * 100));
  const { tFine } = compensateTemperature(adcT);
  const adcP = invert((x) => compensatePressure(x, tFine), 0, 0xfffff, Math.round(pressureHpa * 100 * 256));
  const adcH = invert((x) => compensateHumidity(x, tFine), 0, 0xffff, Math.round(humidity * 1024));
  return { adcT, adcP, adcH };
}

function buildCalibration(): Uint8Array {
  const regs = new Uint8Array(0x100);
  const put16 = (addr: number, v: number) => {
    regs[addr] = v & 0xff;
    regs[addr + 1] = (v >> 8) & 0xff;
  };
  [CAL.T1, CAL.T2, CAL.T3, CAL.P1, CAL.P2, CAL.P3, CAL.P4, CAL.P5, CAL.P6, CAL.P7, CAL.P8, CAL.P9].forEach((v, i) =>
    put16(REG_CALIB_LO + i * 2, v),
  );
  regs[REG_H1] = CAL.H1;
  put16(REG_CALIB_HUM, CAL.H2);
  regs[REG_CALIB_HUM + 2] = CAL.H3;
  regs[REG_CALIB_HUM + 3] = (CAL.H4 >> 4) & 0xff;
  regs[REG_CALIB_HUM + 4] = (CAL.H4 & 0x0f) | ((CAL.H5 & 0x0f) << 4);
  regs[REG_CALIB_HUM + 5] = (CAL.H5 >> 4) & 0xff;
  regs[REG_CALIB_HUM + 6] = CAL.H6 & 0xff;
  return regs;
}

/**
 * Bosch BMP280 (id 0x58) / BME280 (id 0x60, adds humidity) on I2C 0x76 (SDO low) / 0x77 (SDO high). Sleep/forced/normal
 * modes, oversampling-dependent conversion time (status.measuring), standby time and IIR filter follow the datasheet.
 * Live temperature/pressure/humidity are converted back into raw ADC values so the library's compensation returns them.
 * Not modelled: SPI, the 3-wire/SPI bits of `config`.
 */
export class Bme280 extends I2cRegisterDevice {
  readonly sdo: Pin;
  private readonly regs = buildCalibration();
  private measuring = false;
  private timer: ScheduledEvent | null = null;
  private filtered: { t: number; p: number } | null = null;
  private rawCache: { key: string; raw: BmeRaw } | null = null;

  constructor(
    id: string,
    readonly variant: BmeVariant = 'bme280',
    readonly address = 0x76,
    public temperature = 24,
    public pressure = 1013.25,
    public humidity = 45,
  ) {
    super(id, variant, {
      label: variant === 'bmp280' ? t('BMP280 modülünün', 'BMP280 module') : t('BME280 modülünün', 'BME280 module'),
      minSupply: 1.71,
      maxSupply: 3.7,
    });
    this.addPin('CSB');
    this.sdo = this.addPin('SDO');
    this.resetDevice();
  }

  i2cAddress(): number {
    return this.address | (this.selectHigh(this.sdo) ? 1 : 0);
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'temperature') this.temperature = clamp(value, -40, 85);
    else if (key === 'pressure') this.pressure = clamp(value, 300, 1100);
    else if (key === 'humidity') this.humidity = clamp(value, 0, 100);
  }

  getState(): PartState {
    return { powered: this.powered, temperature: this.temperature, pressure: this.pressure, humidity: this.humidity, hasHumidity: this.variant === 'bme280' };
  }

  private resetDevice(): void {
    this.regs.set(buildCalibration());
    this.regs[REG_ID] = CHIP_ID[this.variant];
    // Output registers read 0x80000 / 0x8000 until the first conversion finishes.
    for (const offset of [0, 3, 6]) this.regs[REG_DATA + offset] = 0x80;
    this.measuring = false;
    this.filtered = null;
  }

  private get mode(): number {
    return this.regs[REG_CTRL_MEAS] & 3;
  }

  /** Datasheet typical measurement time in ms for the current oversampling settings. */
  private get measurementTime(): number {
    const osrsT = OVERSAMPLING[(this.regs[REG_CTRL_MEAS] >> 5) & 7];
    const osrsP = OVERSAMPLING[(this.regs[REG_CTRL_MEAS] >> 2) & 7];
    const osrsH = this.variant === 'bme280' ? OVERSAMPLING[this.regs[REG_CTRL_HUM] & 7] : 0;
    return 1 + 2 * osrsT + (osrsP ? 2 * osrsP + 0.5 : 0) + (osrsH ? 2 * osrsH + 0.5 : 0);
  }

  protected readRegister(reg: number): number {
    if (reg === REG_STATUS) return this.measuring ? 0x08 : 0;
    return this.regs[reg];
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === REG_RESET) {
      if (value === 0xb6) {
        this.sim.cancel(this.timer);
        this.timer = null;
        this.resetDevice();
      }
      return;
    }
    if (reg === REG_CTRL_HUM) this.regs[reg] = value & 7;
    else if (reg === REG_CTRL_MEAS || reg === REG_CONFIG) this.regs[reg] = value;
    else return;
    if (reg === REG_CTRL_MEAS) this.applyMode();
  }

  private applyMode(): void {
    if (this.mode === 0) {
      this.sim.cancel(this.timer);
      this.timer = null;
      this.measuring = false;
      return;
    }
    // A forced write while a conversion is already running is ignored; normal-mode rewrites restart the cycle.
    if (this.measuring) return;
    this.sim.cancel(this.timer);
    this.startMeasurement();
  }

  private startMeasurement(): void {
    this.measuring = true;
    this.timer = this.sim.schedule(ms(this.measurementTime), () => this.finishMeasurement());
  }

  private finishMeasurement(): void {
    this.measuring = false;
    this.latchData();
    if (this.mode === 3) {
      const standby = STANDBY_MS[this.variant][(this.regs[REG_CONFIG] >> 5) & 7];
      this.timer = this.sim.schedule(ms(standby), () => this.startMeasurement());
    } else {
      this.timer = null;
      this.regs[REG_CTRL_MEAS] &= ~3; // forced mode returns to sleep
    }
  }

  private rawValues(): BmeRaw {
    const key = `${this.temperature}|${this.pressure}|${this.humidity}`;
    if (this.rawCache?.key !== key) this.rawCache = { key, raw: bmeRawFor(this.temperature, this.pressure, this.humidity) };
    return this.rawCache.raw;
  }

  private latchData(): void {
    const raw = this.rawValues();
    const c = FILTER_COEFFICIENT[(this.regs[REG_CONFIG] >> 2) & 7];
    const prev = this.filtered;
    const t = prev && c > 1 ? Math.round((prev.t * (c - 1) + raw.adcT) / c) : raw.adcT;
    const p = prev && c > 1 ? Math.round((prev.p * (c - 1) + raw.adcP) / c) : raw.adcP;
    this.filtered = { t, p };
    const ctrl = this.regs[REG_CTRL_MEAS];
    const put20 = (addr: number, v: number, enabled: boolean) => {
      const value = enabled ? v : 0x80000;
      this.regs[addr] = value >> 12;
      this.regs[addr + 1] = (value >> 4) & 0xff;
      this.regs[addr + 2] = (value & 0x0f) << 4;
    };
    put20(REG_DATA, p, ((ctrl >> 2) & 7) !== 0);
    put20(REG_DATA + 3, t, ((ctrl >> 5) & 7) !== 0);
    const humOn = this.variant === 'bme280' && (this.regs[REG_CTRL_HUM] & 7) !== 0;
    const h = humOn ? raw.adcH : 0x8000;
    this.regs[REG_DATA + 6] = h >> 8;
    this.regs[REG_DATA + 7] = h & 0xff;
  }
}
