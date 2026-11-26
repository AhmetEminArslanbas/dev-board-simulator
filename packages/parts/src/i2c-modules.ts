import { PartInputAction, PartState, Pin, ms, t } from '@sim/core';
import { hasSource, watchSupply } from './diagnostics';
import { I2cModule, I2cRegisterDevice } from './i2c-device';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// --- TCS34725 ---

const TCS_ENABLE = 0x00;
const TCS_ATIME = 0x01;
const TCS_CONTROL = 0x0f;
const TCS_ID = 0x12;
const TCS_STATUS = 0x13;
const TCS_CDATA = 0x14; // C, R, G, B (little endian words)
const TCS_REGISTER_COUNT = 0x1c;
const TCS_GAIN = [1, 4, 16, 60];
const TCS_CYCLE = 2.4; // ms per integration cycle
const TCS_COUNTS_PER_CYCLE = 1024;

/**
 * AMS TCS34725 colour sensor on I2C 0x29. Inputs are the colour under the sensor (`red`/`green`/`blue`, 0..255) and
 * its `brightness` (0..100 %); the raw 16-bit channel counts scale with integration time (ATIME) and gain (CONTROL),
 * saturating at 1024 counts per cycle. Not modelled: the wait timer and the INT threshold logic.
 */
export class Tcs34725 extends I2cRegisterDevice {
  private readonly regs = new Uint8Array(TCS_REGISTER_COUNT);
  private readyAt = 0;
  private snapshot: Uint8Array = new Uint8Array(8);
  private readonly v33: Pin;

  constructor(
    id: string,
    public red = 128,
    public green = 128,
    public blue = 128,
    public brightness = 10,
  ) {
    super(id, 'tcs34725', {
      label: t('TCS34725 modülünün', 'TCS34725 module'),
      vccName: 'VIN',
      minSupply: 2.7,
      supplyAdvice: t('3.3V (ya da 5V)', '3.3V (or 5V)'),
      maxSupply: 5.5,
    });
    this.v33 = this.addPin('3V3');
    watchSupply(this, this.v33, this.gnd, { name: 'TCS34725', max: 3.7 });
    this.addPin('INT');
    this.addPin('LED');
    this.resetRegisters();
  }

  override get powered(): boolean {
    if (super.powered) return true;
    const v = this.v33.voltage - (this.gnd.voltage || 0);
    return hasSource(this.v33) && !this.gnd.floating && v >= 2.7 && (this.gnd.voltage || 0) < 0.8;
  }

  i2cAddress(): number {
    return 0x29;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'red' || key === 'green' || key === 'blue') this[key] = clamp(Math.round(value), 0, 255);
    else if (key === 'brightness') this.brightness = clamp(value, 0, 100);
  }

  getState(): PartState {
    const [c, r, g, b] = this.channels();
    return { powered: this.powered, red: this.red, green: this.green, blue: this.blue, brightness: this.brightness, clear: c, rawRed: r, rawGreen: g, rawBlue: b };
  }

  private resetRegisters(): void {
    this.regs.fill(0);
    this.regs[TCS_ATIME] = 0xff;
    this.regs[TCS_ID] = 0x44;
    this.readyAt = 0;
  }

  /** Raw [clear, red, green, blue] counts for the current colour, integration time and gain. */
  private channels(): [number, number, number, number] {
    const cycles = 256 - this.regs[TCS_ATIME];
    const max = Math.min(65535, cycles * TCS_COUNTS_PER_CYCLE);
    const gain = TCS_GAIN[this.regs[TCS_CONTROL] & 3];
    const level = (this.brightness / 100) * cycles * TCS_COUNTS_PER_CYCLE * gain;
    const channel = (v: number) => Math.min(max, Math.round((v / 255) * level));
    const [r, g, b] = [channel(this.red), channel(this.green), channel(this.blue)];
    return [Math.min(max, r + g + b), r, g, b];
  }

  private get enabled(): boolean {
    return (this.regs[TCS_ENABLE] & 0x03) === 0x03;
  }

  protected override onTransaction(read: boolean): void {
    super.onTransaction(read);
    const values = this.enabled ? this.channels() : [0, 0, 0, 0];
    values.forEach((v, i) => {
      this.snapshot[i * 2] = v & 0xff;
      this.snapshot[i * 2 + 1] = v >> 8;
    });
  }

  protected readRegister(reg: number): number {
    if (reg === TCS_STATUS) return this.enabled && this.sim.now >= this.readyAt ? 0x01 : 0;
    if (reg >= TCS_CDATA && reg < TCS_CDATA + 8) return this.snapshot[reg - TCS_CDATA];
    return reg < TCS_REGISTER_COUNT ? this.regs[reg] : 0;
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === TCS_ID || reg === TCS_STATUS || reg >= TCS_REGISTER_COUNT) return;
    if (reg === TCS_ENABLE) {
      const wasEnabled = this.enabled;
      this.regs[reg] = value & 0x1b;
      if (this.enabled && !wasEnabled) this.readyAt = this.sim.now + ms((256 - this.regs[TCS_ATIME]) * TCS_CYCLE);
      return;
    }
    this.regs[reg] = value;
  }

  protected override decodePointer(byte: number): number {
    // Command byte: bit 7 = command, bits 6:5 = access type, bits 4:0 = register.
    return byte & 0x1f;
  }
}

// --- MCP4725 ---

const MCP_FULL_SCALE = 4095;
const MCP_OUT_RESISTANCE = 100;
const MCP_PULLDOWN = [Infinity, 1_000, 100_000, 500_000];

/**
 * Microchip MCP4725 12-bit DAC. I2C 0x62 + A0 (Adafruit) or 0x60 + A0 (SparkFun) via the `address` property. VOUT is
 * Vdd * code / 4096. Supports fast mode, "write DAC register" and "write DAC + EEPROM" commands, power-down modes
 * (VOUT pulled down through 1 k / 100 k / 500 k) and the 5-byte status read-back. The EEPROM value is loaded at
 * power-up.
 */
export class Mcp4725 extends I2cModule {
  readonly a0: Pin;
  readonly vout: Pin;
  private code = 0;
  private powerDown = 0;
  private eepromCode = 0;
  private eepromPowerDown = 0;
  private payload: number[] = [];
  private readIndex = 0;
  private wasPowered = false;
  private writeBytes: number[] = [];

  constructor(
    id: string,
    readonly address = 0x62,
  ) {
    super(id, 'mcp4725', { label: t('MCP4725 modülünün', 'MCP4725 module'), minSupply: 2.7, supplyAdvice: '5V', maxSupply: 6.5 });
    this.a0 = this.addPin('A0');
    this.vout = this.addPin('VOUT');
    this.vcc.onChange(() => this.updateOutput());
    this.gnd.onChange(() => this.updateOutput());
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.updateOutput());
  }

  i2cAddress(): number {
    return this.address | (this.selectHigh(this.a0) ? 1 : 0);
  }

  getState(): PartState {
    return { powered: this.powered, code: this.code, voltage: this.outputVoltage(), powerDown: this.powerDown, eeprom: this.eepromCode };
  }

  /** Output voltage the DAC currently produces (0 when powered down or unpowered). */
  outputVoltage(): number {
    if (!this.powered || this.powerDown) return 0;
    return ((this.vcc.voltage - (this.gnd.voltage || 0)) * this.code) / (MCP_FULL_SCALE + 1);
  }

  private updateOutput(): void {
    const powered = this.powered;
    if (powered && !this.wasPowered) {
      this.code = this.eepromCode;
      this.powerDown = this.eepromPowerDown;
    }
    this.wasPowered = powered;
    if (!powered) {
      this.vout.release();
      return;
    }
    const ground = this.gnd.voltage || 0;
    if (this.powerDown) this.vout.drive(ground, MCP_PULLDOWN[this.powerDown]);
    else this.vout.drive(ground + this.outputVoltage(), MCP_OUT_RESISTANCE);
  }

  protected override onTransaction(read: boolean): void {
    this.writeBytes = [];
    if (!read) return;
    const status = 0x80 | (this.powerDown << 1);
    this.payload = [status, this.code >> 4, (this.code & 0x0f) << 4, (this.eepromPowerDown << 5) | (this.eepromCode >> 8), this.eepromCode & 0xff];
    this.readIndex = 0;
  }

  i2cWrite(byte: number): boolean {
    this.writeBytes.push(byte);
    return true;
  }

  i2cRead(): number {
    return this.payload[this.readIndex++] ?? 0xff;
  }

  override i2cStop(): void {
    const b = this.writeBytes;
    this.writeBytes = [];
    if (b.length === 2) {
      // Fast mode: 00 PD1 PD0 D11..D8 | D7..D0
      this.setOutput(((b[0] & 0x0f) << 8) | b[1], (b[0] >> 4) & 3);
    } else if (b.length >= 3) {
      const command = (b[0] >> 5) & 7;
      if (command !== 2 && command !== 3) return;
      const code = (b[1] << 4) | (b[2] >> 4);
      const powerDown = (b[0] >> 1) & 3;
      this.setOutput(code, powerDown);
      if (command === 3) {
        this.eepromCode = code;
        this.eepromPowerDown = powerDown;
      }
    }
  }

  private setOutput(code: number, powerDown: number): void {
    this.code = code & MCP_FULL_SCALE;
    this.powerDown = powerDown;
    this.updateOutput();
  }
}

// --- TF-Luna (I2C mode) ---

const TFL_DIST = 0x00;
const TFL_TICK = 0x06;
const TFL_VERSION = 0x0a;
const TFL_PRODUCT = 0x10;
const TFL_SAVE = 0x20;
const TFL_RESET = 0x21;
const TFL_ADDRESS = 0x22;
const TFL_REGISTER_COUNT = 0x2a;
const TFL_PRODUCT_CODE = 'TF-Luna\0\0\0\0\0\0\0';
const TFL_MAX_CM = 800;

/**
 * Benewake TF-Luna lidar in I2C mode (CFG pin grounded), default address 0x10, as used by the TFLI2C library. Inputs are
 * the measured `distance` (cm), the return signal strength `amplitude` (below 100 the library reports "weak signal",
 * 0xFFFF = overexposed) and the chip `temperature`. The I2C address register (0x22) takes effect immediately.
 * Not modelled: trigger mode, frame-rate dependent update timing, low-power mode.
 */
export class TfLuna extends I2cRegisterDevice {
  readonly cfg: Pin;
  private readonly regs = new Uint8Array(TFL_REGISTER_COUNT);
  private currentAddress: number;

  constructor(
    id: string,
    address = 0x10,
    public distance = 100,
    public amplitude = 1800,
    public temperature = 28,
  ) {
    super(id, 'tf-luna', { label: t('TF-Luna lidarının', 'TF-Luna lidar'), minSupply: 3.7, supplyAdvice: '5V' });
    this.cfg = this.addPin('CFG');
    this.currentAddress = address;
    this.regs[TFL_VERSION] = 1;
    this.regs[TFL_VERSION + 1] = 0;
    this.regs[TFL_VERSION + 2] = 3;
    this.regs[0x25] = 1;
    this.regs[0x26] = 100;
  }

  i2cAddress(): number {
    return this.currentAddress;
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    if (key === 'distance') this.distance = clamp(Math.round(value), 0, TFL_MAX_CM);
    else if (key === 'amplitude') this.amplitude = clamp(Math.round(value), 0, 65535);
    else if (key === 'temperature') this.temperature = clamp(value, -20, 80);
  }

  getState(): PartState {
    return { powered: this.powered, distance: this.distance, amplitude: this.amplitude, temperature: this.temperature, address: this.currentAddress };
  }

  protected readRegister(reg: number): number {
    const word = (value: number, high: boolean) => (high ? (value >> 8) & 0xff : value & 0xff);
    switch (reg) {
      case TFL_DIST:
      case TFL_DIST + 1:
        return word(this.regs[0x25] ? this.distance : 0, reg === TFL_DIST + 1);
      case 0x02:
      case 0x03:
        return word(this.amplitude, reg === 0x03);
      case 0x04:
      case 0x05:
        return word(Math.round(this.temperature * 100) & 0xffff, reg === 0x05);
      case TFL_TICK:
      case TFL_TICK + 1:
        return word(Math.floor(this.sim.now / 1e6) & 0xffff, reg === TFL_TICK + 1);
      case TFL_ADDRESS:
        return this.currentAddress;
      default:
        if (reg >= TFL_PRODUCT && reg < TFL_PRODUCT + TFL_PRODUCT_CODE.length) return TFL_PRODUCT_CODE.charCodeAt(reg - TFL_PRODUCT);
        return reg < TFL_REGISTER_COUNT ? this.regs[reg] : 0;
    }
  }

  protected writeRegister(reg: number, value: number): void {
    if (reg === TFL_ADDRESS) {
      if (value >= 0x08 && value <= 0x77) this.currentAddress = value;
      return;
    }
    if (reg === TFL_SAVE || reg === TFL_RESET || reg < TFL_SAVE || reg >= TFL_REGISTER_COUNT) return;
    this.regs[reg] = value;
  }
}
