import {
  ADCMuxInput,
  ADCMuxInputType,
  AVRADC,
  AVRClock,
  AVREEPROM,
  AVRIOPort,
  AVRSPI,
  AVRTimer,
  AVRTWI,
  AVRUSART,
  AVRWatchdog,
  CPU,
  EEPROMMemoryBackend,
  PinState,
  avrInstruction,
  clockConfig,
} from 'avr8js';
import {
  ClockedDevice,
  MCU_OUTPUT_RESISTANCE,
  NS_PER_S,
  Part,
  PartInputAction,
  PartState,
  Pin,
  RAIL_RESISTANCE,
  RunLimit,
  UartRx,
  UartTx,
  ms,
  t,
} from '@sim/core';
import { AvrBoardSpec, GpioPinSpec, PortName } from './boards';
import { AVR_CHIPS, AvrChip } from './chips';
import { loadHex } from './hex';
import { SpiBus } from './spi-bus';
import { createTwiBus } from './twi-bus';

/** ATmega internal pull-up is 20-50 kΩ. */
const PULLUP_RESISTANCE = 35_000;
const PIN_ABSOLUTE_MAX_CURRENT = 0.04;
/** How long the on-board TX/RX LEDs stay lit after a serial byte (simulated time). */
const SERIAL_LED_NS = ms(50);

interface Machine {
  cpu: CPU;
  ports: Map<PortName, AVRIOPort>;
  /** USART0 first; on the Mega followed by USART1-3. */
  usarts: AVRUSART[];
  spi: AVRSPI;
  twi: AVRTWI;
  adc: AVRADC;
}

export type SerialListener = (byte: number) => void;

interface UartLink {
  tx: UartTx;
  rx: UartRx;
  txPin: Pin;
}

/** UCSRA bits the program cannot change: RXC and UDRE are read-only (TXC is write-one-to-clear, handled by avr8js). */
const UCSRA_STATUS = 0x80 | 0x20;

/**
 * avr8js clears every status bit on a UCSRA write, but on the chip RXC and UDRE stay as they are. A second
 * `Serial.begin()` (TXEN already set, so avr8js never sets UDRE again) would otherwise freeze every later write.
 */
function keepUcsraStatus(cpu: CPU, usart: AVRUSART, ucsra: number): AVRUSART {
  const hook = cpu.writeHooks[ucsra];
  cpu.writeHooks[ucsra] = (value, oldValue, addr, mask) => {
    const status = cpu.data[ucsra] & UCSRA_STATUS;
    const handled = hook(value, oldValue, addr, mask);
    cpu.data[ucsra] |= status;
    return handled;
  };
  return usart;
}

const STANDARD_BAUDS = [300, 600, 1200, 2400, 4800, 9600, 14400, 19200, 28800, 38400, 57600, 76800, 115200, 230400, 250000, 500000, 1000000, 2000000];

export class AvrBoard extends Part implements ClockedDevice {
  machine!: Machine;
  private readonly flash: Uint8Array;
  private readonly chip: AvrChip;
  private readonly eeprom: EEPROMMemoryBackend;
  private readonly nsPerCycle: number;
  private timeBase = 0;
  private gpio: { spec: GpioPinSpec; pin: Pin }[] = [];
  private readonly adcPins = new Map<number, Pin>();
  private readonly overridden = new Set<Pin>();
  private readonly serialListeners = new Set<SerialListener>();
  private uarts: UartLink[] = [];
  private spiBus: SpiBus | null = null;
  private loaded = false;
  private inReset = false;
  private noiseSeed = 0x2545f491;
  private lastTxNs = Number.NEGATIVE_INFINITY;
  private lastRxNs = Number.NEGATIVE_INFINITY;

  logicLevel(pin: Pin): number | undefined {
    return this.gpio.some((g) => g.pin === pin) ? 5 : undefined;
  }

  constructor(
    id: string,
    readonly spec: AvrBoardSpec,
  ) {
    super(id, `arduino-${spec.id}`);
    this.chip = AVR_CHIPS[spec.mcu];
    this.flash = new Uint8Array(this.chip.flashBytes);
    this.eeprom = new EEPROMMemoryBackend(this.chip.eepromBytes);
    this.nsPerCycle = NS_PER_S / spec.frequency;
    for (const g of spec.gpio) {
      const pin = this.addPin(g.name);
      this.gpio.push({ spec: g, pin });
      if (g.adc !== undefined) this.adcPins.set(g.adc, pin);
    }
    for (const a of spec.analogOnly) this.adcPins.set(a.adc, this.addPin(a.name));
    for (const p of spec.power) {
      const pin = this.addPin(p.name);
      if (p.voltage !== null) pin.drive(p.voltage, p.resistance ?? RAIL_RESISTANCE);
    }
    for (const name of spec.extraPins) this.addPin(name);
    this.machine = this.createMachine();
  }

  get timeNs(): number {
    return this.timeBase + this.machine.cpu.cycles * this.nsPerCycle;
  }

  get cpu(): CPU {
    return this.machine.cpu;
  }

  loadProgram(hex: string): void {
    this.flash.fill(0xff);
    loadHex(hex, this.flash);
    this.loaded = true;
    this.reset();
  }

  /** Equivalent to pressing the RESET button: RAM and peripherals cleared, EEPROM kept. */
  reset(): void {
    this.timeBase = this.timeNs;
    this.machine = this.createMachine();
    if (this.simAttached) this.wirePeripherals();
  }

  readEeprom(address: number): number {
    return this.eeprom.readMemory(address);
  }

  /** Baud of USART0 (what the sketch passed to Serial.begin), 0 before begin(). */
  get serialBaud(): number {
    const usart = this.machine.usarts[0];
    if (!usart.rxEnable && !usart.txEnable) return 0;
    // UBRR rounding makes 9600 come out as 9615 etc.; report the standard rate the sketch asked for.
    const standard = STANDARD_BAUDS.find((b) => Math.abs(usart.baudRate - b) / b < 0.03);
    return standard ?? usart.baudRate;
  }

  onSerial(listener: SerialListener): () => void {
    this.serialListeners.add(listener);
    return () => this.serialListeners.delete(listener);
  }

  /** Bytes typed into the serial monitor (USB-serial bridge, bypasses the RX pin). */
  serialWrite(data: string | Uint8Array): void {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const usart = this.machine.usarts[0];
    const queue = [...bytes];
    const pump = () => {
      if (!queue.length) return;
      if (!usart.rxEnable) return; // like real hardware: bytes sent before Serial.begin() are lost
      if (usart.writeByte(queue[0])) {
        queue.shift();
        this.lastRxNs = this.sim.now;
      }
      this.sim.schedule(NS_PER_S / Math.max(usart.baudRate, 300) * 10, pump);
    };
    pump();
  }

  runUntil(targetNs: number, limit: RunLimit): void {
    if (!this.loaded || this.inReset) {
      // A halted CPU keeps its cycle count, so advance the base without double-counting it.
      const held = this.machine.cpu.cycles * this.nsPerCycle;
      this.timeBase = Math.max(this.timeNs, Math.min(targetNs, limit.nextTime())) - held;
      return;
    }
    const cpu = this.machine.cpu;
    const nsPerCycle = this.nsPerCycle;
    const base = this.timeBase;
    let version = limit.version;
    let stopCycles = (Math.min(targetNs, limit.nextTime()) - base) / nsPerCycle;
    while (cpu.cycles < stopCycles) {
      avrInstruction(cpu);
      cpu.tick();
      if (limit.version !== version) {
        version = limit.version;
        stopCycles = (Math.min(targetNs, limit.nextTime()) - base) / nsPerCycle;
      }
    }
  }

  /** On-board RESET button: pressing shorts RESET to GND (MCU held in reset), releasing restores the pull-up. */
  handleInput(action: PartInputAction): void {
    const resetPin = this.pins.get('RESET');
    if (!resetPin) return;
    if (action === 'press') {
      resetPin.drive(0, 10);
      this.enterReset();
    } else if (action === 'release') {
      resetPin.drive(this.spec.vcc, 10_000);
      if (this.inReset && resetPin.isHigh(this.spec.vcc, true)) {
        this.inReset = false;
        this.reset();
      }
    }
  }

  /** Held in reset the AVR tri-states every pin, so start from a fresh machine right away. */
  private enterReset(): void {
    if (this.inReset) return;
    this.inReset = true;
    this.reset();
  }

  getState(): PartState {
    const led = this.pins.get(this.spec.builtinLed)!;
    const now = this.sim.now;
    return {
      builtinLed: led.isHigh(this.spec.vcc),
      running: this.loaded,
      txActive: now - this.lastTxNs < SERIAL_LED_NS,
      rxActive: now - this.lastRxNs < SERIAL_LED_NS,
    };
  }

  private get simAttached(): boolean {
    try {
      return !!this.sim;
    } catch {
      return false;
    }
  }

  protected onAttach(): void {
    for (const [a, b] of this.spec.internal) this.sim.connect(this.pin(a), this.pin(b));
    this.uarts = [this.spec.serial, ...this.spec.extraSerials].map((pins, index) => {
      const txPin = this.pin(pins.tx);
      return {
        txPin,
        tx: new UartTx(this.sim, txPin, 9600, this.spec.vcc),
        rx: new UartRx(this.sim, this.pin(pins.rx), 9600, (byte) => {
          const usart = this.machine.usarts[index];
          if (index === 0) this.lastRxNs = this.sim.now;
          if (usart.rxEnable) usart.writeByte(byte, true);
        }, this.spec.vcc),
      };
    });
    for (const { spec, pin } of this.gpio) {
      pin.onChange(() => this.onPinNetChange(spec, pin));
    }
    for (const name of ['VIN', '3.3V', '5V']) {
      const pin = this.pins.get(name);
      if (pin) pin.onChange(() => this.checkPowerPin(name, pin));
    }
    const resetPin = this.pins.get('RESET');
    if (resetPin) {
      resetPin.drive(this.spec.vcc, 10_000); // on-board pull-up
      resetPin.onChange((p) => {
        const low = !p.isHigh(this.spec.vcc, true);
        if (low && !this.inReset) this.enterReset();
        else if (!low && this.inReset) {
          this.inReset = false;
          this.reset();
        }
      });
    }
    this.wirePeripherals();
    this.scheduleNoise();
  }

  /** Floating inputs pick up noise on real boards; flip their read value at random every 1-3 ms. */
  private scheduleNoise(): void {
    this.sim.schedule(ms(1 + this.random() * 2), () => {
      this.injectNoise();
      this.scheduleNoise();
    });
  }

  private readonly portsRead = new Set<PortName>();

  private injectNoise(): void {
    if (!this.loaded || this.inReset) return;
    const misoPin = this.pin(this.spec.spi.miso);
    for (const { spec, pin } of this.gpio) {
      // SPI slaves answer through the bus bridge, so an idle MISO line is not a wiring mistake.
      if (!pin.floating || pin === misoPin) continue;
      const port = this.machine.ports.get(spec.port);
      if (!port || port.pinState(spec.bit) !== PinState.Input) continue;
      if (this.random() < 0.35) port.setPin(spec.bit, this.random() < 0.5);
      const wired =
        this.portsRead.has(spec.port) && pin.net.pins.some((p) => p.owner !== this && !p.owner.floatingInputsAllowed);
      if (wired) {
        this.sim.circuit.warn(
          `${this.id}:${spec.name}:floating`,
          t(
            `${this.spec.name} pin ${spec.name} boşta (floating): bir şeye bağlı ama hiçbir şey onu HIGH/LOW'a çekmiyor, okunan değer rastgele değişir.`,
            `${this.spec.name} pin ${spec.name} is floating: it is wired to something, but nothing pulls it HIGH or LOW, so readings will fluctuate randomly.`,
          ),
          'warning',
          {
            partId: this.id,
            hint: t(
              `Buton gibi bir anahtarı okuyorsan pinMode(${spec.name}, INPUT_PULLUP) kullan (basılınca LOW okunur) ya da ` +
                'pin ile GND arasına 10 kΩ pull-down direnci koy. Pin çıkış olacaksa setup() içinde pinMode(..., OUTPUT) eksik olabilir.',
              `If reading a switch like a push button, use pinMode(${spec.name}, INPUT_PULLUP) (reads LOW when pressed) or ` +
                'add a 10 kΩ pull-down resistor between the pin and GND. If the pin should be an output, pinMode(..., OUTPUT) may be missing in setup().',
            ),
          },
        );
      }
    }
  }

  private random(): number {
    let x = this.noiseSeed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.noiseSeed = x >>> 0 || 1;
    return this.noiseSeed / 0xffffffff;
  }

  private createMachine(): Machine {
    const { chip } = this;
    const progMem = new Uint16Array(this.flash.buffer);
    const cpu = new CPU(progMem, chip.sramBytes);
    const ports = new Map<PortName, AVRIOPort>();
    for (const [name, config] of chip.ports) {
      ports.set(name, new AVRIOPort(cpu, config));
      // Track which ports the program actually reads: a floating input only matters once it is read.
      const portHook = cpu.readHooks[config.PIN];
      cpu.readHooks[config.PIN] = (addr) => {
        this.portsRead.add(name);
        return portHook ? portHook(addr) : cpu.data[addr];
      };
    }
    const clock = new AVRClock(cpu, this.spec.frequency, clockConfig);
    for (const timer of chip.timers) new AVRTimer(cpu, timer);
    new AVREEPROM(cpu, this.eeprom, chip.eeprom);
    const watchdog = new AVRWatchdog(cpu, chip.watchdog, clock);
    void watchdog;
    // avr8js calls cpu.reset() on a watchdog timeout; `cpu.onWatchdogReset` is only the WDR instruction (kicks the dog).
    cpu.reset = () => void this.sim.schedule(0, () => this.reset());
    return {
      cpu,
      ports,
      usarts: chip.usarts.map((config) => keepUcsraStatus(cpu, new AVRUSART(cpu, config, this.spec.frequency), config.UCSRA)),
      spi: new AVRSPI(cpu, chip.spi, this.spec.frequency),
      twi: new AVRTWI(cpu, chip.twi, this.spec.frequency),
      adc: new AVRADC(cpu, chip.adc),
    };
  }

  /** Connects the (re)created avr8js peripherals to pins, serial listeners and the circuit. */
  private wirePeripherals(): void {
    const { ports, usarts, adc, twi, spi, cpu } = this.machine;
    twi.eventHandler = createTwiBus(
      this.sim,
      cpu,
      twi,
      this.pin(this.spec.i2c.sda),
      this.pin(this.spec.i2c.scl),
      this.spec.frequency,
      this.spec.vcc,
      this.id,
    );
    this.spiBus ??= new SpiBus(
      this.sim,
      this.pin(this.spec.spi.mosi),
      this.pin(this.spec.spi.miso),
      this.pin(this.spec.spi.sck),
      this.spec.vcc,
      this.id,
    );
    this.spiBus.attach(cpu, spi, this.spec.frequency);
    for (const [name, port] of ports) {
      port.addListener(() => this.updatePort(name));
    }
    usarts.forEach((usart, index) => this.wireUsart(usart, this.uarts[index], index === 0));
    adc.onADCRead = (input) => {
      const value = this.readAdc(input);
      this.machine.cpu.addClockEvent(() => adc.completeADCRead(value), adc.sampleCycles);
    };
    this.overridden.clear();
    this.updateAllPins();
    this.syncInputLevels();
  }

  private wireUsart(usart: AVRUSART, link: UartLink, isMonitor: boolean): void {
    const { tx, rx, txPin } = link;
    usart.onConfigurationChange = () => {
      const baud = usart.baudRate;
      tx.baud = baud;
      rx.baud = baud;
      rx.reportBaudMismatch = usart.rxEnable;
      rx.parity = usart.parityEnabled ? (usart.parityOdd ? 'odd' : 'even') : 'none';
      if (usart.txEnable) {
        this.overridden.add(txPin);
        tx.idle();
      } else if (this.overridden.delete(txPin)) {
        this.updateAllPins();
      }
    };
    usart.onByteTransmit = (value) => {
      const end = tx.send(value);
      if (!isMonitor) return;
      this.lastTxNs = this.sim.now;
      this.sim.scheduleAt(end, () => {
        for (const listener of this.serialListeners) listener(value);
      });
    };
  }

  /** A recreated machine starts with every input low; replay the levels the circuit already holds (e.g. an external pull-up). */
  private syncInputLevels(): void {
    for (const { spec, pin } of this.gpio) {
      this.machine.ports.get(spec.port)?.setPin(spec.bit, pin.isHigh(this.spec.vcc, false));
    }
  }

  private readAdc(input: ADCMuxInput): number {
    const adc = this.machine.adc;
    const vref = adc.referenceVoltage;
    let voltage: number;
    switch (input.type) {
      case ADCMuxInputType.SingleEnded:
        voltage = this.adcPins.get(input.channel)?.voltage ?? Number.NaN;
        break;
      case ADCMuxInputType.Constant:
        voltage = input.voltage;
        break;
      case ADCMuxInputType.Temperature:
        voltage = 0.378125;
        break;
      default:
        voltage = 0;
    }
    if (Number.isNaN(voltage)) {
      // Floating input: reads drift around mid-scale like a real unconnected ADC pin.
      return 300 + Math.floor(Math.random() * 400);
    }
    return Math.max(0, Math.min(1023, Math.round((voltage / vref) * 1024)));
  }

  private updateAllPins(): void {
    for (const name of this.machine.ports.keys()) this.updatePort(name);
  }

  private updatePort(portName: PortName): void {
    const port = this.machine.ports.get(portName)!;
    const vcc = this.spec.vcc;
    for (const { spec, pin } of this.gpio) {
      if (spec.port !== portName || this.overridden.has(pin)) continue;
      switch (port.pinState(spec.bit)) {
        case PinState.High:
          pin.drive(vcc, MCU_OUTPUT_RESISTANCE);
          break;
        case PinState.Low:
          pin.drive(0, MCU_OUTPUT_RESISTANCE);
          break;
        case PinState.InputPullUp:
          pin.drive(vcc, PULLUP_RESISTANCE);
          break;
        default:
          pin.release();
      }
    }
  }

  private checkPowerPin(name: string, pin: Pin): void {
    const v = pin.voltage;
    if (Number.isNaN(v)) return;
    const board = this.spec.name;
    const key = `${this.id}:${name}:power`;
    if (name === 'VIN') {
      // Nano clones use an AMS1117 (abs. max 15 V); Uno/Mega NCP1117 tolerate 20 V.
      const max = this.spec.id === 'nano' ? 15 : 20;
      if (v < -0.5) {
        this.sim.circuit.warn(
          key,
          t(
            `${board} VIN pinine ${v.toFixed(1)} V (ters kutup) geliyor. Regülatör ve kart yanar.`,
            `${board} VIN pin receives ${v.toFixed(1)} V (reverse polarity). The regulator and board will be damaged.`,
          ),
          'error',
          {
            partId: this.id,
            hint: t("Pilin + ucunu VIN'e, − ucunu GND'ye bağla.", 'Connect the battery + terminal to VIN and the − terminal to GND.'),
          },
        );
      } else if (v > max) {
        this.sim.circuit.warn(
          key,
          t(
            `${board} VIN: ${v.toFixed(1)} V, mutlak sınır ${max} V. Regülatör yanar.`,
            `${board} VIN: ${v.toFixed(1)} V, absolute maximum ${max} V. The regulator will be damaged.`,
          ),
          'error',
          {
            partId: this.id,
            hint: t(
              "VIN için 7–12 V kullan. Daha yüksek kaynakta önce bir buck (step-down) dönüştürücüyle 9 V'a düşür.",
              'Use 7–12 V for VIN. For higher voltages, step it down to 9 V with a buck converter first.',
            ),
          },
        );
      } else if (v > 12.5) {
        this.sim.circuit.warn(
          key,
          t(
            `${board} VIN: ${v.toFixed(1)} V, önerilen aralık 7–12 V. Regülatör aşırı ısınır, 5V hattından az akım çekilebilir.`,
            `${board} VIN: ${v.toFixed(1)} V, recommended range 7–12 V. The regulator will overheat and limit current on the 5V rail.`,
          ),
          'warning',
          {
            partId: this.id,
            hint: t(
              "Kartı 7–12 V ile besle ya da 5 V'luk bir dönüştürücüyle doğrudan 5V pinine ver.",
              'Power the board with 7–12 V, or feed a regulated 5 V supply directly to the 5V pin.',
            ),
          },
        );
      } else if (v > 0.5 && v < 6.5) {
        this.sim.circuit.warn(
          key,
          t(
            `${board} VIN: ${v.toFixed(1)} V, regülatörün çalışması için en az ~7 V gerekir; 5V hattı düşer.`,
            `${board} VIN: ${v.toFixed(1)} V, the regulator needs at least ~7 V; the 5V rail will droop.`,
          ),
          'warning',
          {
            partId: this.id,
            hint: t(
              "5 V'luk bir kaynağı VIN yerine 5V pinine bağla ya da VIN'e 7–12 V ver.",
              'Connect a 5 V supply to the 5V pin instead of VIN, or supply 7–12 V to VIN.',
            ),
          },
        );
      }
      return;
    }
    const current = pin.current;
    if (name === '3.3V') {
      const max = this.spec.id === 'nano' ? 0.05 : 0.15;
      if (current > max) {
        this.sim.circuit.warn(
          key,
          t(
            `${board} 3.3V pininden ${(current * 1000).toFixed(0)} mA çekiliyor; sınır ${max * 1000} mA. Regülatör ısınır, gerilim düşer.`,
            `${board} 3.3V pin drawing ${(current * 1000).toFixed(0)} mA; limit is ${max * 1000} mA. The regulator will overheat and voltage will drop.`,
          ),
          'warning',
          {
            partId: this.id,
            hint: t(
              'Çok akım çeken 3.3 V modülleri (ESP8266, nRF24 PA/LNA, LoRa) ayrı bir 3.3 V regülatörle (AMS1117-3.3) besle.',
              'Power high-current 3.3 V modules (ESP8266, nRF24 PA/LNA, LoRa) from a dedicated 3.3 V regulator (AMS1117-3.3).',
            ),
          },
        );
      }
    } else if (current > 0.5) {
      this.sim.circuit.warn(
        key,
        t(
          `${board} 5V hattından ${current.toFixed(2)} A çekiliyor. USB en fazla 0.5 A verir, sigorta atar ya da kart resetlenir.`,
          `${board} 5V rail drawing ${current.toFixed(2)} A. USB supplies at most 0.5 A; the fuse will trip or the board will reset.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            "Motor, servo, LED şerit gibi yükleri ayrı bir 5 V güç kaynağından besle; kaynağın GND'sini Arduino GND'siyle ortakla.",
            "Power loads like motors, servos, and LED strips from a separate 5 V supply and share its GND with the Arduino's GND.",
          ),
        },
      );
    }
  }

  private onPinNetChange(spec: GpioPinSpec, pin: Pin): void {
    const port = this.machine.ports.get(spec.port);
    port?.setPin(spec.bit, pin.isHigh(this.spec.vcc, false));
    const v = pin.voltage;
    if (v > this.spec.vcc + 0.5 || v < -0.5) {
      this.sim.circuit.warn(
        `${this.id}:${spec.name}:overvoltage`,
        t(
          `${this.spec.name} pin ${spec.name}: ${v.toFixed(1)} V uygulanıyor; izin verilen aralık -0.5 … ${this.spec.vcc + 0.5} V. ` +
            'Gerçek kartta pin (çoğu zaman tüm mikrodenetleyici) yanar.',
          `${this.spec.name} pin ${spec.name}: ${v.toFixed(1)} V applied; allowed range is -0.5 … ${this.spec.vcc + 0.5} V. ` +
            'On a real board the pin (often the entire microcontroller) will be damaged.',
        ),
        'error',
        {
          partId: this.id,
          hint:
            v < 0
              ? t(
                  "Pine negatif gerilim geliyor: pilin/kaynağın + ve − uçları ters bağlı olabilir. Kaynağın − ucunu GND'ye bağla.",
                  'Negative voltage applied to the pin: the battery/supply + and − terminals may be reversed. Connect the − terminal to GND.',
                )
              : t(
                  `Pine ${this.spec.vcc} V üstü bir kaynak (12 V pil, VIN hattı, motor beslemesi) doğrudan bağlı. Ölçmek için ` +
                    'gerilim bölücü kullan (ör. 12 V için 10 kΩ + 4.7 kΩ), sürmek için transistör/röle ile ayır.',
                  `A source above ${this.spec.vcc} V (12 V battery, VIN rail, motor supply) is wired directly to the pin. Use a ` +
                    'voltage divider to measure it (e.g. 10 kΩ + 4.7 kΩ for 12 V), or isolate with a transistor/relay to drive it.',
                ),
        },
      );
    }
    if (Math.abs(pin.current) > PIN_ABSOLUTE_MAX_CURRENT) {
      this.sim.circuit.warn(
        `${this.id}:${spec.name}:overcurrent`,
        t(
          `${this.spec.name} pin ${spec.name}: ${(Math.abs(pin.current) * 1000).toFixed(0)} mA çekiliyor (mutlak sınır 40 mA). Pin zarar görebilir.`,
          `${this.spec.name} pin ${spec.name}: drawing ${(Math.abs(pin.current) * 1000).toFixed(0)} mA (absolute limit 40 mA). The pin may be damaged.`,
        ),
        'error',
        {
          partId: this.id,
          hint: t(
            "Çıkış pini doğrudan GND/5V'a ya da başka bir çıkışa bağlı olabilir, ya da yük (LED, motor, röle bobini) " +
              'dirençsiz bağlanmış. LED için seri ~220 Ω direnç, motor/röle için transistör veya sürücü modülü kullan.',
            'The output pin may be shorted to GND/5V or another output, or a load (LED, motor, relay coil) ' +
              'is wired without a resistor. Use a ~220 Ω series resistor for an LED, or a transistor/driver module for a motor or relay.',
          ),
        },
      );
    }
  }
}
