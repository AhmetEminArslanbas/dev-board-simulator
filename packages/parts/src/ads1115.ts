import { NS_PER_S, PartState, Pin, ScheduledEvent, t, us } from '@sim/core';
import { I2cModule } from './i2c-device';

const REG_CONVERSION = 0;
const REG_CONFIG = 1;
const REG_LO_THRESH = 2;
const REG_HI_THRESH = 3;

const CFG_OS = 0x8000;
const CFG_MODE_SINGLE = 0x0100;
const FULL_SCALE_V = [6.144, 4.096, 2.048, 1.024, 0.512, 0.256, 0.256, 0.256];
const DATA_RATE_SPS = [8, 16, 32, 64, 128, 250, 475, 860];
const QUEUE_LENGTH = [1, 2, 4, 0];
const ALERT_RESISTANCE = 100;
const RDY_PULSE = us(8);

const toSigned = (v: number): number => (v & 0x8000 ? v - 0x10000 : v);

/**
 * TI ADS1115 16-bit ADC (I2C 0x48..0x4B: ADDR to GND/VDD/SDA/SCL, or the `address` prop when ADDR is open).
 * Config register (MUX single/differential, PGA, single-shot/continuous, data rate -> conversion time, OS bit),
 * conversion and threshold registers, comparator (traditional/window, latch, polarity, queue) and the conversion-ready
 * pulse on ALRT. Inputs A0..A3 read the circuit net voltage. Not modelled: input bias current, noise, ALERT response.
 */
export class Ads1115 extends I2cModule {
  readonly addr: Pin;
  readonly alert: Pin;
  readonly inputs: Pin[];
  private config = 0x8583;
  private lo = 0x8000;
  private hi = 0x7fff;
  private conversion = 0;
  private pointer = REG_CONVERSION;
  private expectPointer = false;
  private writeBytes: number[] = [];
  private readIndex = 0;
  private converting = false;
  private timer: ScheduledEvent | null = null;
  private exceedCount = 0;
  private asserted = false;

  constructor(
    id: string,
    readonly address = 0x48,
  ) {
    super(id, 'ads1115', { label: t('ADS1115 modülünün', 'ADS1115 module'), vccName: 'VDD', minSupply: 2.0, maxSupply: 5.5 });
    this.addr = this.addPin('ADDR');
    this.alert = this.addPin('ALRT');
    this.inputs = [0, 1, 2, 3].map((i) => this.addPin(`A${i}`));
  }

  i2cAddress(): number {
    const wired = [this.gnd, this.vcc, this.sda, this.scl].findIndex((p) => p.net && p.net === this.addr.net);
    return wired >= 0 ? 0x48 + wired : this.address;
  }

  getState(): PartState {
    return { powered: this.powered, voltages: this.inputs.map((p) => this.inputVoltage(p)), conversion: this.conversion, config: this.config };
  }

  protected override onTransaction(read: boolean): void {
    if (!read) {
      this.expectPointer = true;
      this.writeBytes = [];
    }
    this.readIndex = 0;
  }

  i2cWrite(byte: number): boolean {
    if (this.expectPointer) {
      this.pointer = byte & 3;
      this.expectPointer = false;
      return true;
    }
    this.writeBytes.push(byte);
    if (this.writeBytes.length === 2) {
      this.writeRegister(this.pointer, (this.writeBytes[0] << 8) | this.writeBytes[1]);
      this.writeBytes = [];
    }
    return true;
  }

  i2cRead(): number {
    const value = this.readRegister(this.pointer);
    const byte = this.readIndex === 0 ? value >> 8 : value & 0xff;
    this.readIndex ^= 1;
    if (this.readIndex === 0 && this.pointer === REG_CONVERSION) this.releaseLatchedAlert();
    return byte;
  }

  private readRegister(reg: number): number {
    switch (reg) {
      case REG_CONVERSION:
        return this.conversion & 0xffff;
      case REG_CONFIG:
        return (this.config & ~CFG_OS) | (this.converting ? 0 : CFG_OS);
      case REG_LO_THRESH:
        return this.lo;
      default:
        return this.hi;
    }
  }

  private writeRegister(reg: number, value: number): void {
    if (reg === REG_LO_THRESH) this.lo = value;
    else if (reg === REG_HI_THRESH) this.hi = value;
    else if (reg === REG_CONFIG) this.writeConfig(value);
    if (reg !== REG_CONFIG) this.updateAlertPin();
  }

  private get continuous(): boolean {
    return !(this.config & CFG_MODE_SINGLE);
  }

  private writeConfig(value: number): void {
    this.config = value & ~CFG_OS;
    this.sim.cancel(this.timer);
    this.timer = null;
    this.converting = false;
    this.exceedCount = 0;
    this.asserted = false;
    this.updateAlertPin();
    // OS=1 starts a single conversion; a continuous mode write starts converting immediately.
    if (this.continuous || value & CFG_OS) this.startConversion();
  }

  private startConversion(): void {
    this.converting = !this.continuous;
    const duration = NS_PER_S / DATA_RATE_SPS[(this.config >> 5) & 7];
    this.timer = this.sim.schedule(duration, () => this.finishConversion());
  }

  private finishConversion(): void {
    this.conversion = this.measure();
    this.converting = false;
    this.timer = null;
    this.evaluateComparator(toSigned(this.conversion & 0xffff));
    if (this.continuous) this.startConversion();
  }

  private inputVoltage(pin: Pin): number {
    const v = pin.voltage - (this.gnd.voltage || 0);
    return Number.isNaN(v) ? 0 : v;
  }

  /** Differential input selected by MUX, converted with the PGA full scale. */
  private measure(): number {
    const mux = (this.config >> 12) & 7;
    const [p, n]: [number, number | null] =
      mux < 4 ? [[0, 0, 1, 2][mux], [1, 3, 3, 3][mux]] : [mux - 4, null];
    const vp = this.readInput(p);
    const vn = n === null ? 0 : this.readInput(n);
    const fs = FULL_SCALE_V[(this.config >> 9) & 7];
    const code = Math.round(((vp - vn) / fs) * 32768);
    return Math.min(32767, Math.max(-32768, code)) & 0xffff;
  }

  private readInput(index: number): number {
    const pin = this.inputs[index];
    const supply = this.vcc.voltage - (this.gnd.voltage || 0);
    if (pin.floating) {
      this.sim.circuit.warn(
        `${this.id}:floating:A${index}`,
        t(
          `${this.id}: A${index} girişi hiçbir yere bağlı değil, 0 V okunuyor.`,
          `${this.id}: A${index} input is floating, reading 0 V.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            `A${index} pinini ölçmek istediğin sinyale (örn. potansiyometre orta ucu) bağla; boşta kalan giriş anlamlı değer vermez.`,
            `Connect A${index} to the signal you want to measure (e.g. potentiometer wiper); a floating input does not give a meaningful reading.`,
          ),
        },
      );
      return 0;
    }
    const v = this.inputVoltage(pin);
    if (v > supply + 0.3 || v < -0.3) {
      this.sim.circuit.warn(
        `${this.id}:overvoltage:A${index}`,
        t(
          `${this.id}: A${index} girişi ${v.toFixed(2)} V, izinli aralığın (GND-0.3 V .. VDD+0.3 V) dışında.`,
          `${this.id}: A${index} input is ${v.toFixed(2)} V, outside the allowed range (GND-0.3 V .. VDD+0.3 V).`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            `ADS1115 VDD=${supply.toFixed(1)} V ile beslendiği için girişler en fazla VDD+0.3 V olabilir. Sinyali gerilim bölücüyle düşür ya da VDD'yi 5V'a bağla.`,
            `Because ADS1115 is powered with VDD=${supply.toFixed(1)} V, inputs cannot exceed VDD+0.3 V. Scale the signal with a voltage divider or connect VDD to 5V.`,
          ),
        },
      );
    }
    return v;
  }

  private evaluateComparator(code: number): void {
    const queue = QUEUE_LENGTH[this.config & 3];
    if (!queue) {
      this.updateAlertPin();
      return;
    }
    const lo = toSigned(this.lo);
    const hi = toSigned(this.hi);
    if (!(this.lo & 0x8000) && this.hi & 0x8000) {
      this.pulseReady();
      return;
    }
    const window = (this.config & 0x10) !== 0;
    const exceeded = window ? code > hi || code < lo : code > hi;
    const cleared = window ? !exceeded : code < lo;
    if (exceeded) {
      this.exceedCount++;
      if (this.exceedCount >= queue) this.asserted = true;
    } else {
      this.exceedCount = 0;
      if (cleared && !(this.config & 0x04)) this.asserted = false;
    }
    this.updateAlertPin();
  }

  private releaseLatchedAlert(): void {
    if (this.config & 0x04 && this.asserted) {
      this.asserted = false;
      this.exceedCount = 0;
      this.updateAlertPin();
    }
  }

  /** ALRT is open-drain: polarity decides which state pulls the line low. */
  private updateAlertPin(asserted = this.asserted): void {
    if (!QUEUE_LENGTH[this.config & 3]) {
      this.alert.release();
      return;
    }
    const pullLow = this.config & 0x08 ? !asserted : asserted;
    if (pullLow) this.alert.drive(0, ALERT_RESISTANCE);
    else this.alert.release();
  }

  private pulseReady(): void {
    this.updateAlertPin(true);
    this.sim.schedule(RDY_PULSE, () => this.updateAlertPin(false));
  }
}
