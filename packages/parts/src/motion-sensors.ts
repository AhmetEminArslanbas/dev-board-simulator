import { PartInputAction, PartState, Pin, t } from '@sim/core';
import { I2cRegisterDevice } from './i2c-device';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const toInt16 = (v: number) => clamp(Math.round(v), -32768, 32767);
const rad = (deg: number) => (deg * Math.PI) / 180;

// --- HMC5883L ---

const HMC_REG_CRA = 0x00;
const HMC_REG_CRB = 0x01;
const HMC_REG_MODE = 0x02;
const HMC_REG_DATA = 0x03; // X, Z, Y (MSB first)
const HMC_REG_STATUS = 0x09;
const HMC_REG_ID = 0x0a;
const HMC_LSB_PER_GAUSS = [1370, 1090, 820, 660, 440, 390, 330, 230];
const HMC_BIAS = { x: 1.16, y: 1.16, z: 1.08 }; // positive self-test field in gauss
const HMC_ID = [0x48, 0x34, 0x33];

/**
 * Honeywell HMC5883L 3-axis compass (GY-271) on I2C 0x1E. The horizontal field vector follows `heading`/`strength`,
 * the vertical component is `vertical`; data registers are in the datasheet's X, Z, Y order. Gain (CRB), single and
 * continuous mode, the self-test bias and the data-ready bit are modelled; averaging/output rate only affect the
 * data-ready timing, not the values. The chip's DRDY pin is exposed but not driven.
 */
export class Hmc5883l extends I2cRegisterDevice {
  readonly drdy: Pin;
  private readonly regs = new Uint8Array(0x0d);
  private snapshot: Uint8Array = new Uint8Array(6);

  constructor(
    id: string,
    public heading = 0,
    public strength = 0.45,
    public vertical = 0.4,
  ) {
    super(id, 'hmc5883l', {
      label: t('HMC5883L modülünün', 'HMC5883L module'),
      minSupply: 2.16,
      supplyAdvice: t('3.3V (ya da 5V)', '3.3V (or 5V)'),
    });
    this.drdy = this.addPin('DRDY');
    this.resetRegisters();
  }

  i2cAddress(): number {
    return 0x1e;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'heading') this.heading = ((value % 360) + 360) % 360;
    else if (key === 'strength') this.strength = clamp(value, 0, 8);
    else if (key === 'vertical') this.vertical = clamp(value, -8, 8);
  }

  getState(): PartState {
    return { powered: this.powered, heading: this.heading, strength: this.strength, vertical: this.vertical, gain: this.gain };
  }

  private resetRegisters(): void {
    this.regs.fill(0);
    this.regs[HMC_REG_CRA] = 0x10;
    this.regs[HMC_REG_CRB] = 0x20;
    this.regs[HMC_REG_MODE] = 0x01;
    HMC_ID.forEach((b, i) => (this.regs[HMC_REG_ID + i] = b));
  }

  private get gain(): number {
    return HMC_LSB_PER_GAUSS[(this.regs[HMC_REG_CRB] >> 5) & 7];
  }

  private sample(): Uint8Array {
    const bias = this.regs[HMC_REG_CRA] & 3;
    const sign = bias === 1 ? 1 : bias === 2 ? -1 : 0;
    const field = {
      x: this.strength * Math.cos(rad(this.heading)) + sign * HMC_BIAS.x,
      y: this.strength * Math.sin(rad(this.heading)) + sign * HMC_BIAS.y,
      z: this.vertical + sign * HMC_BIAS.z,
    };
    const out = new Uint8Array(6);
    [field.x, field.z, field.y].forEach((g, i) => {
      // Out-of-range samples saturate to -4096 on the real chip.
      const raw = Math.abs(g * this.gain) > 2047 ? -4096 : toInt16(g * this.gain);
      out[i * 2] = (raw >> 8) & 0xff;
      out[i * 2 + 1] = raw & 0xff;
    });
    return out;
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    if (this.regs[HMC_REG_MODE] & 2) return;
    this.snapshot = this.sample();
  }

  protected readRegister(reg: number): number {
    if (reg >= HMC_REG_DATA && reg < HMC_REG_DATA + 6) return this.snapshot[reg - HMC_REG_DATA];
    if (reg === HMC_REG_STATUS) return (this.regs[HMC_REG_MODE] & 2) === 0 ? 0x01 : 0;
    return reg < this.regs.length ? this.regs[reg] : 0;
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === HMC_REG_CRA || reg === HMC_REG_CRB || reg === HMC_REG_MODE) this.regs[reg] = value & (reg === HMC_REG_MODE ? 0x83 : 0xff);
  }

  protected override nextPointer(reg: number): number {
    // After the last data register the pointer rolls back to the first one (datasheet), so burst reads can loop.
    return reg === HMC_REG_DATA + 5 ? HMC_REG_DATA : (reg + 1) & 0xff;
  }
}

// --- ADXL345 ---

const ADXL_DEVID = 0x00;
const ADXL_OFSX = 0x1e;
const ADXL_BW_RATE = 0x2c;
const ADXL_POWER_CTL = 0x2d;
const ADXL_INT_SOURCE = 0x30;
const ADXL_DATA_FORMAT = 0x31;
const ADXL_DATAX0 = 0x32;
const ADXL_REGISTER_COUNT = 0x3a;

/**
 * Analog Devices ADXL345 accelerometer on I2C 0x53 (SDO low) / 0x1D (SDO high). Inputs are acceleration in g. The
 * measure bit (POWER_CTL), range / FULL_RES / justify (DATA_FORMAT) and the OFSx offsets (15.6 mg/LSB) follow the
 * datasheet. Not modelled: FIFO, tap/activity/free-fall detection and the INT1/INT2 outputs.
 */
export class Adxl345 extends I2cRegisterDevice {
  readonly sdo: Pin;
  private readonly regs = new Uint8Array(ADXL_REGISTER_COUNT);
  private snapshot: Uint8Array = new Uint8Array(6);

  constructor(
    id: string,
    public ax = 0,
    public ay = 0,
    public az = 1,
  ) {
    super(id, 'adxl345', { label: t('ADXL345 modülünün', 'ADXL345 module'), minSupply: 2, supplyAdvice: '3.3V', maxSupply: 3.7 });
    this.sdo = this.addPin('SDO');
    this.addPin('CS');
    this.addPin('INT1');
    this.addPin('INT2');
    this.resetRegisters();
  }

  i2cAddress(): number {
    return this.selectHigh(this.sdo) ? 0x1d : 0x53;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'ax' || key === 'ay' || key === 'az') this[key] = clamp(value, -16, 16);
  }

  getState(): PartState {
    return { powered: this.powered, ax: this.ax, ay: this.ay, az: this.az, measuring: this.measuring };
  }

  private resetRegisters(): void {
    this.regs.fill(0);
    this.regs[ADXL_DEVID] = 0xe5;
    this.regs[ADXL_BW_RATE] = 0x0a;
    this.regs[ADXL_INT_SOURCE] = 0x02;
  }

  private get measuring(): boolean {
    return (this.regs[ADXL_POWER_CTL] & 0x08) !== 0;
  }

  private sample(): Uint8Array {
    const out = new Uint8Array(6);
    if (!this.measuring) return out;
    const format = this.regs[ADXL_DATA_FORMAT];
    const range = format & 3;
    const fullRes = (format & 0x08) !== 0;
    const bits = fullRes ? 10 + range : 10;
    const lsbPerG = fullRes ? 256 : 256 / 2 ** range;
    const limit = 2 ** (bits - 1);
    [this.ax, this.ay, this.az].forEach((g, i) => {
      const offset = ((this.regs[ADXL_OFSX + i] << 24) >> 24) * 0.0156 * lsbPerG;
      let raw = clamp(Math.round(g * lsbPerG + offset), -limit, limit - 1);
      if (format & 0x04) raw <<= 16 - bits;
      raw = toInt16(raw);
      out[i * 2] = raw & 0xff;
      out[i * 2 + 1] = (raw >> 8) & 0xff;
    });
    return out;
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    this.snapshot = this.sample();
  }

  protected readRegister(reg: number): number {
    if (reg >= ADXL_DATAX0 && reg < ADXL_DATAX0 + 6) return this.snapshot[reg - ADXL_DATAX0];
    if (reg === ADXL_INT_SOURCE) return this.measuring ? 0x82 : 0x02;
    return reg < ADXL_REGISTER_COUNT ? this.regs[reg] : 0;
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === ADXL_DEVID || (reg >= ADXL_DATAX0 && reg < ADXL_DATAX0 + 6) || reg === ADXL_INT_SOURCE || reg >= ADXL_REGISTER_COUNT) return;
    this.regs[reg] = value;
  }
}

// --- ITG3200 ---

const ITG_WHO_AM_I = 0x00;
const ITG_SMPLRT_DIV = 0x15;
const ITG_DLPF_FS = 0x16;
const ITG_INT_CFG = 0x17;
const ITG_INT_STATUS = 0x1a;
const ITG_TEMP_OUT = 0x1b;
const ITG_GYRO_OUT = 0x1d; // X, Y, Z (MSB first)
const ITG_PWR_MGM = 0x3e;
const ITG_REGISTER_COUNT = 0x3f;
const ITG_LSB_PER_DPS = 14.375;

/**
 * InvenSense ITG-3200 gyroscope on I2C 0x68 (AD0 low) / 0x69 (AD0 high). Inputs are angular rate in deg/s and die
 * temperature; the output is always the +-2000 deg/s scale (14.375 LSB per deg/s). Sleep (PWR_MGM bit 6) zeroes the
 * outputs, H_RESET restores defaults. Not modelled: low-pass filtering, the INT pin and the auxiliary clock input.
 */
export class Itg3200 extends I2cRegisterDevice {
  readonly ad0: Pin;
  private readonly regs = new Uint8Array(ITG_REGISTER_COUNT);
  private snapshot: Uint8Array = new Uint8Array(8);

  constructor(
    id: string,
    public gx = 0,
    public gy = 0,
    public gz = 0,
    public temperature = 25,
  ) {
    super(id, 'itg3200', { label: t('ITG3200 modülünün', 'ITG3200 module'), minSupply: 2.1, supplyAdvice: '3.3V', maxSupply: 3.7 });
    this.ad0 = this.addPin('AD0');
    this.addPin('INT');
    this.addPin('CLKIN');
    this.resetRegisters();
  }

  i2cAddress(): number {
    return this.selectHigh(this.ad0) ? 0x69 : 0x68;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'gx' || key === 'gy' || key === 'gz') this[key] = clamp(value, -2000, 2000);
    else if (key === 'temperature') this.temperature = clamp(value, -40, 105);
  }

  getState(): PartState {
    return { powered: this.powered, gx: this.gx, gy: this.gy, gz: this.gz, temperature: this.temperature, sleeping: this.sleeping };
  }

  get sleeping(): boolean {
    return (this.regs[ITG_PWR_MGM] & 0x40) !== 0;
  }

  private resetRegisters(): void {
    this.regs.fill(0);
    this.regs[ITG_WHO_AM_I] = 0x68;
    this.regs[ITG_INT_STATUS] = 0x05;
  }

  private sample(): Uint8Array {
    const out = new Uint8Array(8);
    if (this.sleeping) return out;
    // Datasheet: T(C) = 35 + (raw + 13200) / 280.
    const words = [(this.temperature - 35) * 280 - 13200, this.gx * ITG_LSB_PER_DPS, this.gy * ITG_LSB_PER_DPS, this.gz * ITG_LSB_PER_DPS];
    words.forEach((w, i) => {
      const v = toInt16(w);
      out[i * 2] = (v >> 8) & 0xff;
      out[i * 2 + 1] = v & 0xff;
    });
    return out;
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    this.snapshot = this.sample();
  }

  protected readRegister(reg: number): number {
    if (reg >= ITG_TEMP_OUT && reg < ITG_GYRO_OUT + 6) return this.snapshot[reg - ITG_TEMP_OUT];
    return reg < ITG_REGISTER_COUNT ? this.regs[reg] : 0;
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === ITG_PWR_MGM && value & 0x80) {
      this.resetRegisters();
      return;
    }
    if (reg === ITG_WHO_AM_I) this.regs[reg] = value & 0x7e;
    else if ([ITG_SMPLRT_DIV, ITG_DLPF_FS, ITG_INT_CFG, ITG_PWR_MGM].includes(reg)) this.regs[reg] = value;
  }
}
