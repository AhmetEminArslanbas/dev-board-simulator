import { NS_PER_MS, NS_PER_US, Part, Simulation, SimulationOptions, t } from '@sim/core';
import { AVR_BOARDS, AvrBoard } from '@sim/mcu-avr';
import { ESP32_BOARDS, Esp32Board } from '@sim/mcu-esp32';
import { PicoBoard } from '@sim/mcu-rp2040';
import { lintCircuit } from './lint';
import {
  A4988,
  Adxl345,
  Battery,
  Breadboard,
  Ads1115,
  Ax12a,
  E32,
  Hmc5883l,
  Itg3200,
  Mcp4725,
  MotorShield,
  Ms56xx,
  Qtr8A,
  Qtr8Rc,
  SbusReceiver,
  Tcs34725,
  TfLuna,
  AnalogJoystick,
  DipSwitch8,
  GasSensor,
  IrReceiver,
  IrRemote,
  Ky040,
  LedBarGraph,
  MembraneKeypad,
  RainSensor,
  SlideSwitch,
  SoilMoistureSensor,
  SoundSensor,
  Bme280,
  Buzzer,
  BlePhone,
  BtPhone,
  DcMotor,
  Dht22,
  Esp01,
  Ds3231,
  Ds18b20,
  Hc05,
  Hc06,
  HcSr04,
  Hx711,
  Ili9341,
  L298n,
  LcdI2c,
  LcdParallel,
  MAX7219_MAX_CHAIN,
  Max7219,
  NEOPIXEL_MAX,
  NeoPixel,
  NeoPixelLayout,
  Tm1637,
  Led,
  LdrModule,
  Mfrc522,
  Mpu6050,
  Neo6m,
  LedColor,
  Nrf24l01,
  NtcModule,
  PirSensor,
  Potentiometer,
  PushButton,
  parseRtcTime,
  Rf433Rx,
  Rf433Tx,
  RelayModule,
  Resistor,
  RfidCard,
  RgbLed,
  Servo,
  SevenSegment,
  SdCardModule,
  Ssd1306,
  Stepper28byj,
  Sx1276,
} from '@sim/parts';

export interface PartDef {
  id: string;
  type: string;
  x?: number;
  y?: number;
  rotate?: number;
  props?: Record<string, unknown>;
}

export interface WireDef {
  from: string;
  to: string;
  color?: string;
  /** Zero-length connection the editor made when a part pin landed on a breadboard hole; not drawn. */
  auto?: boolean;
  /** Intermediate routing points for the editor. */
  points?: [number, number][];
}

export interface ProjectDef {
  version: 1;
  parts: PartDef[];
  wires: WireDef[];
  /** Sketch source per board part id. */
  sketches: Record<string, string>;
}

type PartFactory = (id: string, props: Record<string, unknown>) => Part;

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** I2C addresses are stored as "0x27" strings or numbers. */
const parseAddress = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' ? parseInt(v, 16) : typeof v === 'number' ? v : Number.NaN;
  return Number.isInteger(n) && n > 0 && n < 0x80 ? n : fallback;
};

const clampInt = (v: unknown, fallback: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(num(Number(v), fallback))));

const str = (v: unknown, fallback: string): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : fallback);

/** Bluetooth PINs and names may be stored as numbers ("0000" would lose its zeros) or strings. */
const pinText = (v: unknown): string | undefined => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);

const QTR_KEYS = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'];
const SBUS_KEYS = [...Array.from({ length: 18 }, (_, i) => `ch${i + 1}`), 'frameLost', 'failsafe'];

/** Saved values of live-only inputs (no constructor argument) go through the same path as the running UI slider. */
function withLive<T extends Part>(part: T, props: Record<string, unknown>, keys: readonly string[]): T {
  for (const key of keys) {
    const value = props[key];
    if (value === undefined || value === '') continue;
    const n = Number(value);
    if (Number.isFinite(n)) part.handleInput('set', n, key);
  }
  return part;
}

export const PART_FACTORIES: Record<string, PartFactory> = {
  led: (id, p) => new Led(id, (p.color as LedColor) ?? 'red'),
  resistor: (id, p) => new Resistor(id, num(p.resistance, 220)),
  pushbutton: (id, p) => new PushButton(id, { bounce: p.bounce !== false }),
  potentiometer: (id, p) => new Potentiometer(id, num(p.resistance, 10_000), num(p.value, 0.5)),
  'lcd1602-i2c': (id, p) => new LcdI2c(id, parseAddress(p.address, 0x27), 16, 2),
  'lcd2004-i2c': (id, p) => new LcdI2c(id, parseAddress(p.address, 0x27), 20, 4),
  servo: (id) => new Servo(id),
  buzzer: (id) => new Buzzer(id),
  'relay-module': (id, p) => new RelayModule(id, p.trigger === 'low' ? 'low' : 'high'),
  '7segment': (id, p) => {
    const digits = num(Number(p.digits), 1);
    return new SevenSegment(id, digits === 4 ? 4 : digits === 2 ? 2 : 1, p.common === 'anode' ? 'anode' : 'cathode');
  },
  'hc-sr04': (id, p) => new HcSr04(id, num(p.distance, 100)),
  pir: (id, p) => new PirSensor(id, num(p.delay, 5)),
  dht22: (id, p) => new Dht22(id, num(p.temperature, 24), num(p.humidity, 40), p.model === 'dht11' ? 'dht11' : 'dht22'),
  dht11: (id, p) => new Dht22(id, num(p.temperature, 24), num(p.humidity, 40), 'dht11'),
  ssd1306: (id, p) => new Ssd1306(id, parseAddress(p.address, 0x3c)),
  ds18b20: (id, p) => new Ds18b20(id, num(p.temperature, 25)),
  ldr: (id, p) => new LdrModule(id, num(p.lux, 100), num(p.threshold, 0.5)),
  ntc: (id, p) => new NtcModule(id, num(p.temperature, 24)),
  'rgb-led': (id, p) => new RgbLed(id, p.common === 'anode' ? 'anode' : 'cathode'),
  nrf24l01: (id, p) => new Nrf24l01(id, num(p.extraDistance, 0)),
  hc05: (id, p) =>
    new Hc05(id, {
      name: str(p.name, 'HC-05'),
      pin: pinText(p.pin),
      role: p.role === 'master' || p.role === 1 ? 1 : 0,
      baud: num(Number(p.baud), 9600),
      cmode: p.cmode === 1 || p.cmode === '1' ? 1 : p.cmode === 2 || p.cmode === '2' ? 2 : 0,
      bind: str(p.bind, '').replace(/[^0-9a-fA-F]/g, ''),
      extraDistance: num(p.extraDistance, 0),
    }),
  hc06: (id, p) => new Hc06(id, { name: str(p.name, 'linvor'), pin: pinText(p.pin), baud: num(Number(p.baud), 9600), extraDistance: num(p.extraDistance, 0) }),
  'ble-phone': (id, p) => new BlePhone(id, { targetName: str(p.targetName, ''), extraDistance: num(p.extraDistance, 0) }),
  'bt-phone': (id, p) => new BtPhone(id, { pin: pinText(p.pin), autoSend: str(p.autoSend, ''), extraDistance: num(p.extraDistance, 0) }),
  sx1276: (id, p) => new Sx1276(id, num(p.extraDistance, 0)),
  'rf433-tx': (id, p) => new Rf433Tx(id, num(p.extraDistance, 0)),
  'rf433-rx': (id, p) => new Rf433Rx(id, num(p.extraDistance, 0)),
  mpu6050: (id, p) =>
    new Mpu6050(id, parseAddress(p.address, 0x68), num(p.ax, 0), num(p.ay, 0), num(p.az, 1), num(p.gx, 0), num(p.gy, 0), num(p.gz, 0), num(p.temperature, 25)),
  battery: (id, p) => new Battery(id, num(p.voltage, 12)),
  hmc5883l: (id, p) => new Hmc5883l(id, num(p.heading, 0), num(p.strength, 0.45), num(p.vertical, 0.4)),
  adxl345: (id, p) => new Adxl345(id, num(p.ax, 0), num(p.ay, 0), num(p.az, 1)),
  itg3200: (id, p) => new Itg3200(id, num(p.gx, 0), num(p.gy, 0), num(p.gz, 0), num(p.temperature, 25)),
  tcs34725: (id, p) => new Tcs34725(id, num(p.red, 128), num(p.green, 128), num(p.blue, 128), num(p.brightness, 10)),
  mcp4725: (id, p) => new Mcp4725(id, parseAddress(p.address, 0x62)),
  ms5611: (id, p) => new Ms56xx(id, 'ms5611', num(p.temperature, 24), num(p.pressure, 1013.25)),
  ms5837: (id, p) => new Ms56xx(id, 'ms5837', num(p.temperature, 24), num(p.pressure, 1013.25)),
  'tf-luna': (id, p) => new TfLuna(id, parseAddress(p.address, 0x10), num(p.distance, 100), num(p.amplitude, 1800), num(p.temperature, 28)),
  'qtr-8rc': (id, p) => withLive(new Qtr8Rc(id), p, QTR_KEYS),
  'qtr-8a': (id, p) => withLive(new Qtr8A(id), p, QTR_KEYS),
  e32: (id, p) => new E32(id, num(p.extraDistance, 0)),
  'sbus-receiver': (id, p) => withLive(new SbusReceiver(id, p.inverted === true, p.parity !== false), p, SBUS_KEYS),
  ax12a: (id, p) => withLive(new Ax12a(id, clampInt(p.servoId, 1, 0, 253), clampInt(p.position, 512, 0, 1023)), p, ['temperature', 'load']),
  'motor-shield': (id) => new MotorShield(id),
  breadboard: (id) => new Breadboard(id),
  bmp280: (id, p) => new Bme280(id, 'bmp280', parseAddress(p.address, 0x76), num(p.temperature, 24), num(p.pressure, 1013.25), 0),
  bme280: (id, p) => new Bme280(id, 'bme280', parseAddress(p.address, 0x76), num(p.temperature, 24), num(p.pressure, 1013.25), num(p.humidity, 45)),
  ds3231: (id, p) => new Ds3231(id, parseRtcTime(p.datetime), num(p.temperature, 25)),
  ads1115: (id, p) => new Ads1115(id, parseAddress(p.address, 0x48)),
  hx711: (id, p) => new Hx711(id, num(p.weight, 0), num(p.scale, 420), Number(p.rate) === 80 ? 80 : 10),
  'ky-040': (id) => new Ky040(id),
  'analog-joystick': (id) => new AnalogJoystick(id),
  'membrane-keypad': (id) => new MembraneKeypad(id),
  'ir-receiver': (id) => new IrReceiver(id),
  'ir-remote': (id) => new IrRemote(id),
  'slide-switch': (id, p) => new SlideSwitch(id, num(p.value, 0)),
  'dip-switch-8': (id, p) => new DipSwitch8(id, num(p.value, 0)),
  'gas-sensor': (id, p) => new GasSensor(id, num(p.ppm, 200), num(p.threshold, 0.5)),
  'soil-moisture': (id, p) => new SoilMoistureSensor(id, num(p.moisture, 30), num(p.threshold, 0.6)),
  'rain-sensor': (id, p) => new RainSensor(id, num(p.wetness, 0), num(p.threshold, 0.6)),
  'sound-sensor': (id, p) => new SoundSensor(id, num(p.level, 10), num(p.threshold, 0.5)),
  'led-bar-graph': (id, p) => new LedBarGraph(id, (p.color as LedColor) ?? 'red'),
  neopixel: (id) => new NeoPixel(id, 'neopixel', 1),
  'neopixel-ring': (id, p) => new NeoPixel(id, 'neopixel-ring', clampInt(p.pixels, 16, 1, 256)),
  'neopixel-matrix': (id, p) => {
    const rows = clampInt(p.rows, 8, 1, 32);
    const cols = clampInt(p.cols, 8, 1, 32);
    const layout: NeoPixelLayout = p.layout === 'serpentine' ? 'serpentine' : 'rows';
    return new NeoPixel(id, 'neopixel-matrix', Math.min(rows * cols, NEOPIXEL_MAX), cols, layout);
  },
  max7219: (id, p) => new Max7219(id, clampInt(p.chain, 1, 1, MAX7219_MAX_CHAIN)),
  tm1637: (id) => new Tm1637(id),
  ili9341: (id) => new Ili9341(id),
  lcd1602: (id) => new LcdParallel(id),
  'stepper-28byj': (id) => new Stepper28byj(id),
  a4988: (id) => new A4988(id),
  l298n: (id, p) => new L298n(id, p.enaJumper !== false, p.enbJumper !== false),
  'dc-motor': (id, p) => new DcMotor(id, clampInt(p.ratedVoltage, 6, 3, 24)),
  mfrc522: (id) => new Mfrc522(id),
  'rfid-card': (id, p) => new RfidCard(id, str(p.uid, 'DEADBEEF'), p.near === true),
  neo6m: (id, p) =>
    new Neo6m(id, {
      latitude: num(Number(p.latitude), 39.9334),
      longitude: num(Number(p.longitude), 32.8597),
      altitude: num(Number(p.altitude), 850),
      speed: num(Number(p.speed), 0),
      course: num(Number(p.course), 0),
      satellites: clampInt(p.satellites, 8, 0, 12),
      fix: p.fix !== false,
      startTime: typeof p.datetime === 'string' && p.datetime && !Number.isNaN(Date.parse(p.datetime)) ? new Date(p.datetime) : undefined,
    }),
  'sd-card': (id) => new SdCardModule(id),
  esp01: (id, p) => new Esp01(id, { networks: typeof p.networks === 'string' ? p.networks : undefined }),
};
for (const spec of Object.values(AVR_BOARDS)) {
  PART_FACTORIES[`arduino-${spec.id}`] = (id) => new AvrBoard(id, spec);
}
for (const spec of Object.values(ESP32_BOARDS)) {
  PART_FACTORIES[spec.type] = (id, p) =>
    new Esp32Board(id, spec, {
      windowNs: p.syncWindowMs === undefined ? undefined : clampInt(p.syncWindowMs, 40, 2, 1000) * NS_PER_MS,
      quantumNs: p.syncQuantumUs === undefined ? undefined : clampInt(p.syncQuantumUs, 1000, 100, 20_000) * NS_PER_US,
    }, {
      networks: typeof p.wifiNetworks === 'string' ? p.wifiNetworks : undefined,
      rssi: p.wifiRssi === undefined ? undefined : clampInt(p.wifiRssi, -55, -100, -20),
      internet: typeof p.internet === 'boolean' ? p.internet : undefined,
      extraDistance: p.extraDistance === undefined ? undefined : clampInt(p.extraDistance, 0, 0, 2000),
    });
}
PART_FACTORIES['pi-pico'] = (id, p) => new PicoBoard(id, { clockMHz: p.clockMHz === undefined ? undefined : clampInt(p.clockMHz, 125, 1, 125) });

const PICO_FQBN = 'rp2040:rp2040:rpipico';

export function boardFqbn(type: string): string | undefined {
  if (type === 'pi-pico') return PICO_FQBN;
  if (ESP32_BOARDS[type]) return ESP32_BOARDS[type].fqbn;
  return AVR_BOARDS[type.replace(/^arduino-/, '')]?.fqbn;
}

/** A board that runs firmware: AVR boards take Intel HEX text, the Pico UF2 bytes, ESP32 boards a merged flash image. */
export type McuBoard = AvrBoard | PicoBoard | Esp32Board;
export type Firmware = string | Uint8Array;

export function isMcuBoard(part: Part): part is McuBoard {
  return part instanceof AvrBoard || part instanceof PicoBoard || part instanceof Esp32Board;
}

/** Freezes or thaws the QEMU processes behind ESP32 boards (the other boards stop with the simulation loop). */
export function setSimulationPaused(sim: Simulation, paused: boolean): void {
  for (const part of sim.parts.values()) if (part instanceof Esp32Board) part.setPaused(paused);
}

/** Releases external resources (QEMU processes); call before dropping a simulation. */
export function disposeSimulation(sim: Simulation): void {
  for (const part of sim.parts.values()) if (part instanceof Esp32Board) part.shutdown();
}

export function createPart(def: PartDef): Part {
  const factory = PART_FACTORIES[def.type];
  if (!factory) throw new Error(t(`Bilinmeyen parça türü: ${def.type}`, `Unknown part type: ${def.type}`));
  const part = factory(def.id, def.props ?? {});
  part.canvasPosition = { x: def.x ?? 0, y: def.y ?? 0 };
  return part;
}

/** Builds a ready-to-run simulation; firmware is loaded separately via `loadFirmware`. */
export function buildSimulation(project: ProjectDef, options?: SimulationOptions): Simulation {
  const sim = new Simulation(options);
  for (const def of project.parts) sim.addPart(createPart(def));
  for (const wire of project.wires) sim.connect(wire.from, wire.to);
  sim.circuit.build();
  lintCircuit(sim, isMcuBoard);
  return sim;
}

export function loadFirmware(sim: Simulation, boardId: string, firmware: Firmware): void {
  const board = sim.getPart(boardId);
  if (board instanceof AvrBoard && typeof firmware === 'string') board.loadProgram(firmware);
  else if ((board instanceof PicoBoard || board instanceof Esp32Board) && typeof firmware !== 'string') board.loadProgram(firmware);
  else
    throw new Error(
      t(
        `${boardId} için uygun olmayan firmware türü ya da bir mikrodenetleyici kartı değil`,
        `Incompatible firmware type for ${boardId} or not a microcontroller board`,
      ),
    );
}
export * from './editing';
export * from './lint';
