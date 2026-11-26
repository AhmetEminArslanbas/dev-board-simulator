import type { Pin } from './circuit';
import type { Part } from './part';

/**
 * Byte-level SPI target. The bus master (an MCU's SPI peripheral) finds targets whose MOSI and SCK pins share nets
 * with its own and whose CS pin is currently LOW; byte timing is handled by the master from its SPI clock.
 */
export interface SpiTarget {
  readonly mosi: Pin;
  readonly miso: Pin;
  readonly sck: Pin;
  /** Active-low chip select. */
  readonly cs: Pin;
  /** CS fell: a new transaction starts. */
  spiSelect(): void;
  /** Byte shifted in on MOSI; returns the byte shifted out on MISO. */
  spiTransfer(mosiByte: number): number;
  /** CS rose: the transaction ended. */
  spiDeselect(): void;
}

export function isSpiTarget(part: Part): part is Part & SpiTarget {
  const t = part as Partial<SpiTarget>;
  return typeof t.spiTransfer === 'function' && !!t.mosi && !!t.sck && !!t.cs;
}
