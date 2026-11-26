import { GPIOPinState, type Logger, type RP2040, Simulator, USBCDC } from 'rp2040js';
import { ClockedDevice, Part, PartState, Pin, RAIL_RESISTANCE, RunLimit, UartRx, UartTx, t } from '@sim/core';
import { bootromB1 } from './bootrom';
import {
  FUNC_I2C,
  FUNC_SPI,
  FUNC_UART,
  PICO_GPIO_COUNT,
  PICO_LED_GPIO,
  PICO_POWER_PINS,
  PICO_VCC,
  gpioName,
  i2cInstance,
  i2cRole,
  spiInstance,
  spiRole,
  uartInstance,
  uartRole,
} from './boards';
import { attachI2c, I2cPins } from './i2c-bus';
import { SpiBus, SpiPins } from './spi-bus';
import { FlashSegment, parseUf2 } from './uf2';

const FLASH_START = 0x10000000;
/** GPIO output driver: ~40-50 ohm at the default 4 mA drive; internal pulls are 50-80 kohm. */
const OUTPUT_RESISTANCE = 50;
const PULL_RESISTANCE = 50_000;
const ADC_MAX = 4095;
const ADC_TEMP_27C = 0.706;
/** Pins are 3.3 V logic: anything above IOVDD + 0.3 V is outside the datasheet's absolute maximum. */
const MAX_PIN_VOLTAGE = 3.6;
const DEFAULT_BAUD = 115200;

/** rp2040js logs accesses to registers it does not model (harmless for the sketches we run); its default logger throws. */
const SILENT_LOGGER: Logger = { debug() {}, info() {}, warn() {}, error() {} };

export type SerialListener =(byte: number) => void;

export interface PicoOptions {
  /** Instruction rate in MHz. Lower values trade firmware speed for simulation speed. */
  clockMHz?: number;
}

interface Machine {
  simulator: Simulator;
  rp: RP2040;
  cdc: USBCDC;
  /** Last level pushed into each GPIO input (avoids spurious edge interrupts). */
  inputLevels: boolean[];
}

export class PicoBoard extends Part implements ClockedDevice {
  machine!: Machine;
  private readonly nsPerCycle: number;
  private readonly gpio: Pin[] = [];
  private readonly serialListeners = new Set<SerialListener>();
  private spiBuses: SpiBus[] = [];
  private readonly uartBauds = [DEFAULT_BAUD, DEFAULT_BAUD];
  private readonly uartTx = new Map<Pin, UartTx>();
  private readonly uartRx: { instance: number; receiver: UartRx }[] = [];
  private image: FlashSegment[] = [];
  private timeBase = 0;
  private loaded = false;
  private inReset = false;
  private noiseSeed = 0x2545f491;

  constructor(
    id: string,
    options: PicoOptions = {},
  ) {
    super(id, 'pi-pico');
    this.nsPerCycle = 1000 / Math.max(1, options.clockMHz ?? 125);
    for (let i = 0; i < PICO_GPIO_COUNT; i++) this.gpio.push(this.addPin(gpioName(i)));
    for (const p of PICO_POWER_PINS) {
      const pin = this.addPin(p.name);
      if (p.voltage !== null) pin.drive(p.voltage, p.resistance ?? RAIL_RESISTANCE);
    }
    this.machine = this.createMachine();
  }

  get timeNs(): number {
    return this.timeBase + this.machine.simulator.clock.nanos;
  }

  /** Flashes a UF2 image (as produced by arduino-cli for rp2040:rp2040) and restarts the board. */
  loadProgram(uf2: Uint8Array): void {
    this.image = parseUf2(uf2);
    this.loaded = true;
    this.reset();
  }

  /** Equivalent to pressing RUN: everything restarts from the flashed image. */
  reset(): void {
    this.timeBase = this.timeNs;
    this.machine = this.createMachine();
    if (this.simAttached) this.wirePeripherals();
  }

  onSerial(listener: SerialListener): () => void {
    this.serialListeners.add(listener);
    return () => this.serialListeners.delete(listener);
  }

  /** Bytes typed into the serial monitor: delivered to the USB CDC `Serial` port. */
  serialWrite(data: string | Uint8Array): void {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    for (const byte of bytes) this.machine.cdc.sendSerialByte(byte);
  }

  runUntil(targetNs: number, limit: RunLimit): void {
    if (!this.loaded || this.inReset) {
      this.timeBase = Math.max(this.timeNs, Math.min(targetNs, limit.nextTime()));
      return;
    }
    const { rp, simulator } = this.machine;
    const { core } = rp;
    const clock = simulator.clock;
    const nsPerCycle = this.nsPerCycle;
    let version = limit.version;
    let stopNs = Math.min(targetNs, limit.nextTime()) - this.timeBase;
    while (clock.nanos < stopNs) {
      if (core.waiting) {
        const next = clock.nanosToNextAlarm;
        const remaining = stopNs - clock.nanos;
        clock.tick(next > 0 ? Math.min(next, remaining) : remaining);
      } else {
        clock.tick(core.executeInstruction() * nsPerCycle);
      }
      if (limit.version !== version) {
        version = limit.version;
        stopNs = Math.min(targetNs, limit.nextTime()) - this.timeBase;
      }
    }
  }

  getState(): PartState {
    return { builtinLed: this.gpio[PICO_LED_GPIO].isHigh(PICO_VCC), running: this.loaded };
  }

  private get simAttached(): boolean {
    try {
      return !!this.sim;
    } catch {
      return false;
    }
  }

  protected onAttach(): void {
    this.spiBuses = [0, 1].map((instance) => new SpiBus(this.sim, () => this.spiPins(instance), PICO_VCC, this.id));
    this.gpio.forEach((pin, index) => pin.onChange(() => this.onPinNetChange(index)));
    this.attachUartReceivers();
    const run = this.pin('RUN');
    run.drive(PICO_VCC, 10_000); // on-board pull-up; the RUN pin resets the chip while LOW
    run.onChange((p) => {
      const low = !p.isHigh(PICO_VCC, true);
      if (low && !this.inReset) this.inReset = true;
      else if (!low && this.inReset) {
        this.inReset = false;
        this.reset();
      }
    });
    this.wirePeripherals();
  }

  private createMachine(): Machine {
    const simulator = new Simulator();
    const rp = simulator.rp2040;
    rp.logger = SILENT_LOGGER;
    rp.loadBootrom(bootromB1); // also clears flash, so it must come before the image
    for (const segment of this.image) rp.flash.set(segment.data, segment.address - FLASH_START);
    rp.core.PC = FLASH_START; // the boot ROM's own flash search is skipped; boot2 starts at the flash base
    const cdc = new USBCDC(rp.usbCtrl);
    cdc.onSerialData = (buffer) => {
      for (const byte of buffer) for (const listener of this.serialListeners) listener(byte);
    };
    return { simulator, rp, cdc, inputLevels: new Array<boolean>(PICO_GPIO_COUNT).fill(false) };
  }

  /** Connects the (re)created rp2040js peripherals to the pins and the circuit. */
  private wirePeripherals(): void {
    const { rp } = this.machine;
    for (let i = 0; i < PICO_GPIO_COUNT; i++) rp.gpio[i].addListener(() => this.updatePin(i));
    rp.uart.forEach((uart, index) => {
      uart.onBaudRateChange = (baud) => {
        this.uartBauds[index] = baud;
        for (const rx of this.uartRx) {
          if (rx.instance !== index) continue;
          rx.receiver.baud = baud;
          rx.receiver.reportBaudMismatch = true;
        }
        this.uartPin(index, 0)?.drive(PICO_VCC, OUTPUT_RESISTANCE);
      };
      uart.onByte = (byte) => this.uartSend(index, byte);
    });
    const adc = rp.adc;
    const sample = adc.onADCRead;
    adc.onADCRead = (channel) => {
      adc.channelValues[channel] = this.readAdc(channel);
      sample(channel);
    };
    rp.i2c.forEach((i2c, index) => attachI2c(this.sim, rp, i2c, () => this.i2cPins(index), this.id));
    rp.spi.forEach((spi, index) => this.spiBuses[index].attach(rp, spi));
    for (let i = 0; i < PICO_GPIO_COUNT; i++) {
      this.updatePin(i);
      this.pushInput(i);
    }
  }

  /** The GPIO routed to `func` for instance `instance`, by role. */
  private routedPins(func: number, instance: number, instanceOf: (g: number) => number, roleOf: (g: number) => number): Map<number, Pin> {
    const result = new Map<number, Pin>();
    for (let g = 0; g < PICO_GPIO_COUNT; g++) {
      if (this.machine.rp.gpio[g].functionSelect === func && instanceOf(g) === instance) result.set(roleOf(g), this.gpio[g]);
    }
    return result;
  }

  private i2cPins(instance: number): I2cPins {
    const pins = this.routedPins(FUNC_I2C, instance, i2cInstance, i2cRole);
    return { sda: pins.get(0), scl: pins.get(1) };
  }

  private spiPins(instance: number): SpiPins {
    const pins = this.routedPins(FUNC_SPI, instance, spiInstance, spiRole);
    return { miso: pins.get(0), sck: pins.get(2), mosi: pins.get(3) };
  }

  private uartPin(instance: number, role: number): Pin | undefined {
    return this.routedPins(FUNC_UART, instance, uartInstance, uartRole).get(role);
  }

  private uartSend(instance: number, byte: number): void {
    const pin = this.uartPin(instance, 0);
    if (!pin) return;
    let tx = this.uartTx.get(pin);
    if (!tx) {
      tx = new UartTx(this.sim, pin, this.uartBauds[instance], PICO_VCC, OUTPUT_RESISTANCE);
      this.uartTx.set(pin, tx);
    }
    tx.baud = this.uartBauds[instance];
    tx.send(byte);
  }

  /** UART RX pins listen from the start; bytes are only delivered while the firmware has that pin routed to the UART. */
  private attachUartReceivers(): void {
    for (let g = 0; g < PICO_GPIO_COUNT; g++) {
      if (uartRole(g) !== 1) continue;
      const instance = uartInstance(g);
      const receiver = new UartRx(
        this.sim,
        this.gpio[g],
        DEFAULT_BAUD,
        (byte) => {
          const { rp } = this.machine;
          const uart = rp.uart[instance];
          if (rp.gpio[g].functionSelect === FUNC_UART && uart.rxEnabled) uart.feedByte(byte);
        },
        PICO_VCC,
      );
      this.uartRx.push({ instance, receiver });
    }
  }

  private updatePin(index: number): void {
    const rp = this.machine.rp;
    const pin = this.gpio[index];
    const gpio = rp.gpio[index];
    // A UART TX pin is driven by the bit-level transmitter, not by the pad state.
    if (gpio.functionSelect === FUNC_UART && uartRole(index) === 0 && rp.uart[uartInstance(index)].enabled) return;
    switch (gpio.value) {
      case GPIOPinState.High:
        pin.drive(PICO_VCC, OUTPUT_RESISTANCE);
        break;
      case GPIOPinState.Low:
        pin.drive(0, OUTPUT_RESISTANCE);
        break;
      case GPIOPinState.InputPullUp:
        pin.drive(PICO_VCC, PULL_RESISTANCE);
        break;
      case GPIOPinState.InputPullDown:
        pin.drive(0, PULL_RESISTANCE);
        break;
      default:
        pin.release();
    }
  }

  private pushInput(index: number): void {
    const { rp, inputLevels } = this.machine;
    const level = this.gpio[index].isHigh(PICO_VCC, false);
    if (inputLevels[index] === level) return;
    inputLevels[index] = level;
    rp.gpio[index].setInputValue(level);
  }

  private checkPinLimits(name: string, pin: Pin, voltage: number): void {
    if (voltage < -0.5) {
      this.sim.circuit.warn(
        `${this.id}:${name}:negative`,
        t(
          `Pico ${name} pinine ${voltage.toFixed(1)} V (negatif) uygulanıyor; izin verilen en düşük −0.3 V. Pin zarar görür.`,
          `Pico ${name} pin has ${voltage.toFixed(1)} V (negative) applied; minimum allowed is −0.3 V. The pin will be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "Kaynağın + ve − uçları ters bağlı olabilir: − ucu GND'ye, + ucu (gerekirse bölücüyle) pine gelmeli.",
            'The supply + and − terminals may be reversed: connect − to GND and + (through a divider if needed) to the pin.',
          ),
        },
      );
    }
    const current = Math.abs(pin.current);
    if (current > 0.012) {
      this.sim.circuit.warn(
        `${this.id}:${name}:overcurrent`,
        t(
          `Pico ${name} pininden ${(current * 1000).toFixed(0)} mA çekiliyor (sınır 12 mA). Pin zarar görebilir.`,
          `Pico ${name} pin drawing ${(current * 1000).toFixed(0)} mA (limit 12 mA). The pin may be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "Çıkış doğrudan GND/3V3'e ya da dirençsiz bir yüke bağlı olabilir. LED için seri ~100–220 Ω direnç, motor/röle için transistör ya da sürücü modülü kullan.",
            'The output may be shorted to GND/3V3 or driving a load without a resistor. Use a ~100–220 Ω series resistor for an LED, or a transistor/driver module for a motor or relay.',
          ),
        },
      );
    }
  }

  private onPinNetChange(index: number): void {
    this.pushInput(index);
    const voltage = this.gpio[index].voltage;
    if (Number.isNaN(voltage)) return;
    this.checkPinLimits(gpioName(index), this.gpio[index], voltage);
    if (voltage <= MAX_PIN_VOLTAGE) return;
    this.sim.circuit.warn(
      `${this.id}:${gpioName(index)}:overvoltage`,
      t(
        `Pico ${gpioName(index)} pinine ${voltage.toFixed(1)} V uygulanıyor: Pico 3.3 V lojiktir ve pinleri 5 V toleranslı değildir (en fazla ~3.6 V). Pin zarar görebilir.`,
        `Pico ${gpioName(index)} pin has ${voltage.toFixed(1)} V applied: Pico uses 3.3 V logic and its pins are not 5 V tolerant (max ~3.6 V). The pin may be damaged.`,
      ),
      'error',
      {
        partId: this.id,
        hint: t(
          '5 V çıkışı (Uno/Nano/Mega pini, 5V hattı, 5 V modül çıkışı) doğrudan Pico pinine bağlama: seviye dönüştürücü kullan ' +
            "ya da iki dirençli gerilim bölücü koy (ör. 1 kΩ + 2 kΩ ile 5 V → 3.3 V). Modülü mümkünse 3V3'ten besle.",
          'Do not wire a 5 V output (Uno/Nano/Mega pin, 5V rail, 5 V module output) directly to a Pico pin: use a level shifter ' +
            'or a two-resistor voltage divider (e.g. 1 kΩ + 2 kΩ for 5 V → 3.3 V). Power the module from 3V3 if possible.',
        ),
      },
    );
  }

  private readAdc(channel: number): number {
    let voltage: number;
    if (channel <= 2) voltage = this.gpio[26 + channel].voltage;
    else if (channel === 3) voltage = this.pin('VSYS').voltage / 3; // ADC3 reads VSYS/3 on the Pico
    else voltage = ADC_TEMP_27C;
    if (Number.isNaN(voltage)) {
      // Floating input: reads drift around mid-scale like a real unconnected ADC pin.
      return Math.floor(1500 + this.random() * 1100);
    }
    return Math.max(0, Math.min(ADC_MAX, Math.round((voltage / PICO_VCC) * ADC_MAX)));
  }

  private random(): number {
    let x = this.noiseSeed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x >>> 0 || 1;
    return this.noiseSeed / 0xffffffff;
  }
}
