import type { Pin } from './circuit';
import type { Part } from './part';

/**
 * Transaction-level I2C target. The bus master (an MCU's TWI peripheral) finds targets whose SDA and SCL pins
 * share nets with its own SDA/SCL and addresses them; byte timing is handled by the master from its SCL clock.
 */
export interface I2cTarget {
  readonly sda: Pin;
  readonly scl: Pin;
  /** 7-bit address the target currently answers to. */
  i2cAddress(): number;
  /** Address matched; `read` = master will read. Return false to NACK (e.g. unpowered). */
  i2cStart(read: boolean): boolean;
  /** Byte written by the master; return true to ACK. */
  i2cWrite(byte: number): boolean;
  /** Byte requested by the master. */
  i2cRead(): number;
  i2cStop(): void;
}

export function isI2cTarget(part: Part): part is Part & I2cTarget {
  const t = part as Partial<I2cTarget>;
  return typeof t.i2cAddress === 'function' && typeof t.i2cWrite === 'function' && !!t.sda && !!t.scl;
}
