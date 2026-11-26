import { MCU_OUTPUT_RESISTANCE, Pin } from './circuit';
import { t } from './i18n';
import type { Simulation } from './simulation';
import { NS_PER_S } from './time';

/** Bit-level 8N1 UART transmitter driving a pin with real timing. */
export class UartTx {
  private busyUntil = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly pin: Pin,
    public baud: number,
    private readonly highVoltage = 5,
    private readonly resistance = MCU_OUTPUT_RESISTANCE,
  ) {}

  idle(): void {
    this.pin.drive(this.highVoltage, this.resistance);
  }

  get busy(): boolean {
    return this.busyUntil > this.sim.now;
  }

  /** Queues a byte; returns the time its stop bit ends. */
  send(byte: number): number {
    const bitNs = NS_PER_S / this.baud;
    const start = Math.max(this.sim.now, this.busyUntil);
    const levels = [0];
    for (let i = 0; i < 8; i++) levels.push((byte >> i) & 1);
    levels.push(1);
    levels.forEach((level, i) => {
      this.sim.scheduleAt(start + i * bitNs, () =>
        this.pin.drive(level ? this.highVoltage : 0, this.resistance),
      );
    });
    this.busyUntil = start + 10 * bitNs;
    return this.busyUntil;
  }
}

const FRAMING_STREAK_WARN = 3;

/** Bit-level 8N1 UART receiver sampling a pin in the middle of each bit. */
export class UartRx {
  private receiving = false;
  enabled = true;
  /** Parity bit after the data bits; a mismatch is counted but the byte is still delivered (like the AVR USART flag). */
  parity: 'none' | 'even' | 'odd' = 'none';
  /** Idle-low line (e.g. SBUS): the logic level is the inverse of the pin level. */
  inverted = false;
  framingErrors = 0;
  parityErrors = 0;
  /** Warn when frames keep failing at this baud (set by receivers whose baud is known to be configured and live). */
  reportBaudMismatch = false;
  private framingStreak = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly pin: Pin,
    public baud: number,
    private readonly onByte: (byte: number) => void,
    private readonly vcc = 5,
  ) {
    pin.onChange(() => this.onEdge());
  }

  private level(): boolean {
    // A floating pin counts as idle on both polarities (high when normal, low when inverted).
    return this.inverted ? !this.pin.isHigh(this.vcc, false) : this.pin.isHigh(this.vcc, true);
  }

  private onEdge(): void {
    if (!this.enabled || this.receiving || this.level()) return;
    this.receiving = true;
    const bitNs = NS_PER_S / this.baud;
    const start = this.sim.now;
    let value = 0;
    // Verify the start bit at its centre (glitch rejection), then sample 8 data bits and the stop bit.
    this.sim.scheduleAt(start + bitNs / 2, () => {
      if (this.level()) {
        this.receiving = false;
        this.badFrame();
        return;
      }
      for (let i = 0; i < 8; i++) {
        this.sim.scheduleAt(start + (1.5 + i) * bitNs, () => {
          if (this.level()) value |= 1 << i;
        });
      }
      let parityBit = 0;
      const stopAt = this.parity === 'none' ? 9.5 : 10.5;
      if (this.parity !== 'none') {
        this.sim.scheduleAt(start + 9.5 * bitNs, () => {
          parityBit = this.level() ? 1 : 0;
        });
      }
      this.sim.scheduleAt(start + stopAt * bitNs, () => {
        this.receiving = false;
        if (this.parity !== 'none') {
          let ones = parityBit;
          for (let i = 0; i < 8; i++) ones += (value >> i) & 1;
          if (ones % 2 !== (this.parity === 'even' ? 0 : 1)) this.parityErrors++;
        }
        if (!this.level()) {
          this.framingErrors++;
          this.badFrame();
          return;
        }
        this.framingStreak = 0;
        this.onByte(value);
      });
    });
  }

  /** Frames that fail repeatedly (stop bit low, or a start bit that is gone at its centre) mean the sender runs at another baud. */
  private badFrame(): void {
    if (++this.framingStreak >= FRAMING_STREAK_WARN && this.reportBaudMismatch) this.warnBaudMismatch();
  }

  private warnBaudMismatch(): void {
    this.sim.circuit.warn(
      `${this.pin.id}:baud-mismatch`,
      t(
        `${this.pin.id}: seri hat ${this.baud} baud ile dinleniyor ama art arda ${FRAMING_STREAK_WARN} bozuk çerçeve geldi; iki uçtaki baud hızı farklı.`,
        `${this.pin.id}: serial line listening at ${this.baud} baud, but ${FRAMING_STREAK_WARN} consecutive framing errors occurred; baud rates differ at the two ends.`,
      ),
      'warning',
      {
        partId: this.pin.owner.id,
        hint: t(
          `Karşı uç ${this.baud} baud'dan farklı bir hızda gönderiyor. Sketch'teki Serial.begin(...) hızını modülün hızına eşitle ` +
            '(HC-05/HC-06 ve NEO-6M varsayılanı 9600, ESP-01 genelde 115200 ya da 9600; modül hızını AT komutuyla da değiştirebilirsin). ' +
            'Hızlar aynıysa sinyal ters çevrilmiş olabilir (SBUS gibi, boştayken LOW): araya inverter koy ya da modüldeki ters çevirme ayarını kapat.',
          `The remote end is transmitting at a rate other than ${this.baud} baud. Match Serial.begin(...) in your sketch to the module's baud rate ` +
            '(HC-05/HC-06 and NEO-6M default to 9600, ESP-01 is usually 115200 or 9600; you can also change the module rate with an AT command). ' +
            'If the rates match, the signal may be inverted (like SBUS, idle LOW): insert an inverter or disable inversion on the module.',
        ),
      },
    );
  }
}
