import { I2cTarget, Part, Pin, t } from '@sim/core';
import { I2C_MODULE_PULLUP, hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';

export interface I2cModuleOptions {
  /** Part name used in the "no supply" warning, e.g. "MPU6050'nin". */
  label: string;
  vccName?: string;
  /** Lowest supply voltage at which the module answers. */
  minSupply?: number;
  supplyAdvice?: string;
  /** Datasheet absolute maximum supply (default: only reversed polarity is checked). */
  maxSupply?: number;
  /** Typical module consumption (A) incl. the breakout's power LED and regulator. */
  supplyCurrent?: number;
}

/** Shared plumbing of I2C breakout modules: SDA/SCL/supply pins, board pull-ups, supply check, NACK when unpowered. */
export abstract class I2cModule extends Part implements I2cTarget {
  readonly sda: Pin;
  readonly scl: Pin;
  readonly vcc: Pin;
  readonly gnd: Pin;
  private readonly options: Required<I2cModuleOptions>;

  protected constructor(id: string, type: string, options: I2cModuleOptions) {
    super(id, type);
    this.options = { vccName: 'VCC', minSupply: 2.4, supplyAdvice: '5V', maxSupply: Infinity, supplyCurrent: 0.0015, ...options };
    this.vcc = this.addPin(this.options.vccName);
    this.gnd = this.addPin('GND');
    watchSupply(this, this.vcc, this.gnd, { name: options.label.split(' ')[0] ?? this.type, max: this.options.maxSupply, current: this.options.supplyCurrent });
    this.scl = this.addPin('SCL');
    this.sda = this.addPin('SDA');
    this.addElement(new ResistanceElement(this.sda, this.vcc, I2C_MODULE_PULLUP));
    this.addElement(new ResistanceElement(this.scl, this.vcc, I2C_MODULE_PULLUP));
  }

  get powered(): boolean {
    const v = this.vcc.voltage - this.gnd.voltage;
    return hasSource(this.vcc) && !Number.isNaN(v) && v >= this.options.minSupply && (this.gnd.voltage || 0) < 0.8;
  }

  /** Address-select pin wired to a high level (SDO/AD0 style). */
  protected selectHigh(pin: Pin): boolean {
    return pin.voltage - (this.gnd.voltage || 0) > 1.5;
  }

  abstract i2cAddress(): number;

  i2cStart(read: boolean): boolean {
    if (!this.powered) {
      warnUnpowered(this, `${this.options.label} ${t("(I2C'ye cevap vermiyor)", '(not answering on I2C)')}`, this.options.vccName, this.options.supplyAdvice);
      return false;
    }
    this.onTransaction(read);
    return true;
  }

  protected onTransaction(_read: boolean): void {}

  abstract i2cWrite(byte: number): boolean;
  abstract i2cRead(): number;
  i2cStop(): void {}
}

/** Register-file device: first written byte selects the register, the pointer auto-increments on every access. */
export abstract class I2cRegisterDevice extends I2cModule {
  private pointer = 0;
  private expectPointer = false;

  protected abstract readRegister(reg: number): number;
  protected abstract writeRegister(reg: number, value: number): void;

  protected nextPointer(reg: number): number {
    return (reg + 1) & 0xff;
  }

  /** Register number encoded in the first written byte (e.g. TCS34725 command bits are masked off). */
  protected decodePointer(byte: number): number {
    return byte;
  }

  protected override onTransaction(read: boolean): void {
    if (!read) this.expectPointer = true;
  }

  i2cWrite(byte: number): boolean {
    if (this.expectPointer) {
      this.pointer = this.decodePointer(byte);
      this.expectPointer = false;
      return true;
    }
    this.writeRegister(this.pointer, byte);
    this.pointer = this.nextPointer(this.pointer);
    return true;
  }

  i2cRead(): number {
    const value = this.readRegister(this.pointer);
    this.pointer = this.nextPointer(this.pointer);
    return value;
  }
}
