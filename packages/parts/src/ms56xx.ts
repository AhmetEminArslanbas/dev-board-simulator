import { PartInputAction, PartState, Pin, ms, t } from '@sim/core';
import { I2cModule } from './i2c-device';

export type Ms56xxModel = 'ms5611' | 'ms5837';

const CMD_RESET = 0x1e;
const CMD_ADC_READ = 0x00;
const CMD_PROM = 0xa0;
const CMD_CONVERT_D1 = 0x40;
const CMD_CONVERT_D2 = 0x50;
const ADC_MAX = 0xffffff;
const CONVERSION_TIME_MS = [0.6, 1.2, 2.3, 4.6, 9.1, 18.1]; // datasheet maxima for OSR 256..8192 (+ margin)

/** PROM contents: word 0 = factory data (MS5837: CRC nibble + version), 1..6 = calibration coefficients, 7 = CRC (MS5611). */
const PROM: Record<Ms56xxModel, number[]> = {
  ms5611: [0x3132, 40127, 36924, 23317, 23282, 33464, 28312, 0],
  ms5837: [0x0340, 34982, 36352, 20328, 22354, 26646, 26146, 0], // version 0x1A = MS5837-30BA
};

/** CRC4 over the PROM as the datasheets / the BlueRobotics and Rob Tillaart libraries compute it. */
export function ms56xxCrc4(prom: readonly number[], model: Ms56xxModel): number {
  const words = [...prom];
  if (model === 'ms5837') {
    words[0] &= 0x0fff;
    words[7] = 0;
  } else {
    words[7] &= 0xff00;
  }
  let rem = 0;
  for (let i = 0; i < 16; i++) {
    rem ^= i % 2 === 1 ? words[i >> 1] & 0xff : words[i >> 1] >> 8;
    for (let bit = 8; bit > 0; bit--) rem = rem & 0x8000 ? ((rem << 1) ^ 0x3000) & 0xffff : (rem << 1) & 0xffff;
  }
  return (rem >> 12) & 0x0f;
}

function buildProm(model: Ms56xxModel): number[] {
  const prom = [...PROM[model]];
  const crc = ms56xxCrc4(prom, model);
  if (model === 'ms5837') prom[0] |= crc << 12;
  else prom[7] |= crc;
  return prom;
}

export interface Ms56xxResult {
  /** 0.01 degC */
  temperature: number;
  /** 0.01 mbar (MS5611) or 0.1 mbar (MS5837-30BA), the units the libraries' P variable holds. */
  pressure: number;
}

/** Datasheet compensation including the second-order terms, in 64-bit integers like the libraries. */
export function ms56xxCompensate(model: Ms56xxModel, prom: readonly number[], d1: number, d2: number): Ms56xxResult {
  const c = prom.map((v) => BigInt(v));
  const D1 = BigInt(d1);
  const D2 = BigInt(d2);
  const dT = D2 - c[5] * 256n;
  let temp = 2000n + (dT * c[6]) / 8388608n;
  let sens = c[1] * 32768n + (c[3] * dT) / 256n;
  let off = c[2] * 65536n + (c[4] * dT) / 128n;
  let t2 = 0n;
  let off2 = 0n;
  let sens2 = 0n;
  const delta = temp - 2000n;
  if (model === 'ms5611') {
    if (temp < 2000n) {
      t2 = (dT * dT) / 2147483648n;
      off2 = (5n * delta * delta) / 2n;
      sens2 = off2 / 2n;
      if (temp < -1500n) {
        const d = temp + 1500n;
        off2 += 7n * d * d;
        sens2 += (11n * d * d) / 2n;
      }
    }
  } else if (temp / 100n < 20n) {
    t2 = (3n * dT * dT) / 8589934592n;
    off2 = (3n * delta * delta) / 2n;
    sens2 = (5n * delta * delta) / 8n;
    if (temp / 100n < -15n) {
      const d = temp + 1500n;
      off2 += 7n * d * d;
      sens2 += 4n * d * d;
    }
  } else {
    t2 = (2n * dT * dT) / 137438953472n;
    off2 = (delta * delta) / 16n;
  }
  temp -= t2;
  off -= off2;
  sens -= sens2;
  const scaled = (D1 * sens) / 2097152n - off;
  return { temperature: Number(temp), pressure: Number(model === 'ms5611' ? scaled / 32768n : scaled / 8192n) };
}

/** Smallest x in [lo, hi] with f(x) >= target for a non-decreasing f. */
function searchRaw(f: (x: number) => number, target: number, lo = 0, hi = ADC_MAX): number {
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return Math.abs(f(lo) - target) <= Math.abs(f(hi) - target) ? lo : hi;
}

/** ADC words D1 (pressure) and D2 (temperature) that the compensation formulas turn into the given physical values. */
export function ms56xxRawFor(model: Ms56xxModel, temperatureC: number, pressureMbar: number): { d1: number; d2: number } {
  const prom = buildProm(model);
  const d2 = searchRaw((x) => ms56xxCompensate(model, prom, 0, x).temperature, Math.round(temperatureC * 100));
  const scale = model === 'ms5611' ? 100 : 10;
  const d1 = searchRaw((x) => ms56xxCompensate(model, prom, x, d2).pressure, Math.round(pressureMbar * scale));
  return { d1, d2 };
}

const LIMITS: Record<Ms56xxModel, { temperature: [number, number]; pressure: [number, number] }> = {
  ms5611: { temperature: [-40, 85], pressure: [10, 1200] },
  ms5837: { temperature: [-20, 85], pressure: [0, 30000] },
};

/**
 * TE MS5611 barometer (GY-63 board, I2C 0x77 / 0x76 with CSB high) and Blue Robotics MS5837-30BA pressure sensor
 * (fixed 0x76). Command protocol: reset 0x1E, PROM read 0xA0.., convert D1/D2 0x40/0x50 + 2 x OSR, ADC read 0x00.
 * The PROM carries a valid CRC4 and the ADC words are computed so the libraries' compensation returns exactly the
 * `temperature` (degC) and `pressure` (mbar) inputs. A conversion takes the datasheet time; reading the ADC before
 * it ends returns 0. Not modelled: SPI.
 */
export class Ms56xx extends I2cModule {
  readonly csb: Pin | null;
  private readonly prom: number[];
  private raw: { key: string; d1: number; d2: number } | null = null;
  private adc = 0;
  private readyAt = 0;
  private pendingConversion: 'd1' | 'd2' | null = null;
  private payload: number[] = [];
  private readIndex = 0;
  private lastCommand = -1;

  constructor(
    id: string,
    readonly model: Ms56xxModel,
    public temperature = 24,
    public pressure = 1013.25,
  ) {
    super(id, model, {
      label: model === 'ms5611' ? t('MS5611 modülünün', 'MS5611 module') : t('MS5837 sensörünün', 'MS5837 sensor'),
      minSupply: 1.8,
      supplyAdvice: '3.3V',
      maxSupply: 3.7,
    });
    this.csb = model === 'ms5611' ? this.addPin('CSB') : null;
    if (model === 'ms5611') {
      this.addPin('SDO');
      this.addPin('PS');
    }
    this.prom = buildProm(model);
  }

  i2cAddress(): number {
    if (this.model === 'ms5837') return 0x76;
    return this.csb && this.selectHigh(this.csb) ? 0x76 : 0x77;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    const { temperature, pressure } = LIMITS[this.model];
    if (key === 'temperature') this.temperature = Math.min(temperature[1], Math.max(temperature[0], value));
    else if (key === 'pressure') this.pressure = Math.min(pressure[1], Math.max(pressure[0], value));
  }

  getState(): PartState {
    return { powered: this.powered, temperature: this.temperature, pressure: this.pressure };
  }

  private rawValues(): { d1: number; d2: number } {
    const key = `${this.temperature}|${this.pressure}`;
    if (this.raw?.key !== key) this.raw = { key, ...ms56xxRawFor(this.model, this.temperature, this.pressure) };
    return this.raw;
  }

  protected override onTransaction(_read: boolean): void {
    this.lastCommand = -1;
  }

  i2cWrite(byte: number): boolean {
    if (this.lastCommand >= 0) return true;
    this.lastCommand = byte;
    if (byte === CMD_RESET) {
      this.adc = 0;
      this.pendingConversion = null;
    } else if (byte >= CMD_PROM && byte <= CMD_PROM + 0x0e) {
      const word = this.prom[(byte - CMD_PROM) >> 1];
      this.payload = [word >> 8, word & 0xff];
      this.readIndex = 0;
    } else if (byte === CMD_ADC_READ) {
      const done = this.pendingConversion !== null && this.sim.now >= this.readyAt;
      if (done) {
        const { d1, d2 } = this.rawValues();
        this.adc = this.pendingConversion === 'd1' ? d1 : d2;
        this.pendingConversion = null;
      } else if (this.pendingConversion !== null) {
        this.adc = 0;
      }
      this.payload = [(this.adc >> 16) & 0xff, (this.adc >> 8) & 0xff, this.adc & 0xff];
      this.readIndex = 0;
    } else if (byte >= CMD_CONVERT_D1 && byte <= 0x5a && (byte & 1) === 0) {
      const isD2 = byte >= CMD_CONVERT_D2;
      const osr = ((isD2 ? byte - CMD_CONVERT_D2 : byte - CMD_CONVERT_D1) >> 1) & 7;
      this.pendingConversion = isD2 ? 'd2' : 'd1';
      this.readyAt = this.sim.now + ms(CONVERSION_TIME_MS[Math.min(osr, 5)]);
    }
    return true;
  }

  i2cRead(): number {
    return this.payload[this.readIndex++] ?? 0;
  }
}
