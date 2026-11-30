import type { PartDef, ProjectDef, WireDef } from './index';

/** Pure, immutable edit operations on a project; the editor keeps old snapshots for undo. */

/** Board part types: the `arduino-*` AVR boards, the Raspberry Pi Pico and the ESP32 boards. */
export const isBoardType = (type: string): boolean => type.startsWith('arduino-') || type === 'pi-pico' || type.startsWith('esp32-');

const ID_PREFIX: Record<string, string> = {
  'arduino-uno': 'uno',
  'arduino-nano': 'nano',
  'arduino-mega': 'mega',
  'pi-pico': 'pico',
  'esp32-devkit': 'esp32',
  'esp32-c3-devkit': 'esp32c3',
  pushbutton: 'btn',
  potentiometer: 'pot',
  resistor: 'r',
  led: 'led',
  'lcd1602-i2c': 'lcd',
  'lcd2004-i2c': 'lcd',
  servo: 'servo',
  buzzer: 'bz',
  'relay-module': 'relay',
  '7segment': 'sevseg',
  'hc-sr04': 'sonar',
  pir: 'pir',
  dht22: 'dht',
  ssd1306: 'oled',
  ds18b20: 'temp',
  ldr: 'ldr',
  ntc: 'ntc',
  'rgb-led': 'rgb',
  nrf24l01: 'radio',
  hc05: 'bt',
  hc06: 'bt',
  'bt-phone': 'phone',
  'ble-phone': 'ble',
  sx1276: 'lora',
  'rf433-tx': 'rftx',
  'rf433-rx': 'rfrx',
  mpu6050: 'imu',
  bmp280: 'bmp',
  bme280: 'bme',
  ds3231: 'rtc',
  ads1115: 'adc',
  hx711: 'scale',
  'ky-040': 'enc',
  'analog-joystick': 'joy',
  'membrane-keypad': 'keypad',
  'ir-receiver': 'ir',
  'ir-remote': 'remote',
  'slide-switch': 'sw',
  'dip-switch-8': 'dip',
  'gas-sensor': 'gas',
  'soil-moisture': 'soil',
  'rain-sensor': 'rain',
  'sound-sensor': 'mic',
  'led-bar-graph': 'bar',
  neopixel: 'px',
  'neopixel-ring': 'ring',
  'neopixel-matrix': 'matrix',
  max7219: 'max',
  tm1637: 'tm',
  ili9341: 'tft',
  lcd1602: 'lcd',
  'stepper-28byj': 'stepper',
  a4988: 'drv',
  l298n: 'l298n',
  'dc-motor': 'motor',
  mfrc522: 'rfid',
  'rfid-card': 'card',
  neo6m: 'gps',
  'sd-card': 'sd',
  esp01: 'esp',
  dht11: 'dht',
  battery: 'batt',
  hmc5883l: 'compass',
  adxl345: 'accel',
  itg3200: 'gyro',
  tcs34725: 'color',
  mcp4725: 'dac',
  ms5611: 'baro',
  ms5837: 'depth',
  'tf-luna': 'lidar',
  'qtr-8rc': 'qtr',
  'qtr-8a': 'qtr',
  e32: 'e32',
  'sbus-receiver': 'sbus',
  ax12a: 'ax',
  'motor-shield': 'shield',
  breadboard: 'bb',
};

export function nextPartId(project: ProjectDef, type: string): string {
  const prefix = ID_PREFIX[type] ?? type.replace(/[^a-z0-9]/gi, '').toLowerCase();
  const used = new Set(project.parts.map((p) => p.id));
  if (!used.has(prefix) && isBoardType(type)) return prefix;
  for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
}

export const BLANK_SKETCH = `void setup() {
  Serial.begin(9600);
}

void loop() {
}
`;

export function addPart(project: ProjectDef, part: Omit<PartDef, 'id'> & { id?: string }): ProjectDef {
  const id = part.id ?? nextPartId(project, part.type);
  const next: ProjectDef = { ...project, parts: [...project.parts, { ...part, id }] };
  if (isBoardType(part.type) && next.sketches[id] === undefined) {
    next.sketches = { ...next.sketches, [id]: BLANK_SKETCH };
  }
  return next;
}

const partOf = (ref: string) => ref.slice(0, ref.indexOf('.'));
const pinOf = (ref: string) => ref.slice(ref.indexOf('.') + 1);

export function removePart(project: ProjectDef, id: string): ProjectDef {
  const sketches = { ...project.sketches };
  delete sketches[id];
  return {
    ...project,
    parts: project.parts.filter((p) => p.id !== id),
    wires: project.wires.filter((w) => partOf(w.from) !== id && partOf(w.to) !== id),
    sketches,
  };
}

export function updatePart(project: ProjectDef, id: string, change: Partial<PartDef>): ProjectDef {
  return { ...project, parts: project.parts.map((p) => (p.id === id ? { ...p, ...change } : p)) };
}

/** Part ids end up in wire refs (`id.pin`), sketch file names (`id.ino`) and C-like tab names. */
export const isValidPartId = (id: string): boolean => /^[A-Za-z_][A-Za-z0-9_-]{0,31}$/.test(id);

/** Renames a part and rewrites every wire and sketch that refers to it; unchanged if `newId` is invalid or taken. */
export function renamePart(project: ProjectDef, oldId: string, newId: string): ProjectDef {
  if (oldId === newId || !isValidPartId(newId) || project.parts.some((p) => p.id === newId)) return project;
  if (!project.parts.some((p) => p.id === oldId)) return project;
  const ref = (r: string) => (partOf(r) === oldId ? `${newId}.${pinOf(r)}` : r);
  const sketches = { ...project.sketches };
  if (oldId in sketches) {
    sketches[newId] = sketches[oldId];
    delete sketches[oldId];
  }
  return {
    ...project,
    parts: project.parts.map((p) => (p.id === oldId ? { ...p, id: newId } : p)),
    wires: project.wires.map((w) => ({ ...w, from: ref(w.from), to: ref(w.to) })),
    sketches,
  };
}

export function rotatePart(project: ProjectDef, id: string): ProjectDef {
  const part = project.parts.find((p) => p.id === id);
  return part ? updatePart(project, id, { rotate: ((part.rotate ?? 0) + 90) % 360 }) : project;
}

const WIRE_PALETTE = ['#3fa34d', '#2f6fde', '#e8a33d', '#9b59b6', '#d9534f', '#16a2b8'];

export function defaultWireColor(from: string, to: string, index: number): string {
  const pins = [pinOf(from), pinOf(to)];
  if (pins.some((p) => /^GND/i.test(p) || /^(C|CATHODE)$/i.test(p))) return '#222222';
  if (pins.some((p) => /^(5V|3\.3V|3V3|VBUS|VSYS|VCC|VIN|IOREF)/i.test(p))) return '#d62828';
  return WIRE_PALETTE[index % WIRE_PALETTE.length];
}

/** Adds a wire unless it would connect a pin to itself or duplicate an existing one. */
export function addWire(project: ProjectDef, wire: Omit<WireDef, 'color'> & { color?: string }): ProjectDef {
  if (wire.from === wire.to) return project;
  const exists = project.wires.some(
    (w) => (w.from === wire.from && w.to === wire.to) || (w.from === wire.to && w.to === wire.from),
  );
  if (exists) return project;
  const color = wire.color ?? defaultWireColor(wire.from, wire.to, project.wires.length);
  return { ...project, wires: [...project.wires, { ...wire, color }] };
}

/** Replaces the editor's hidden breadboard wires that touch `ownerId` with `pairs` (pin, hole). */
export function setAutoWires(project: ProjectDef, ownerId: string, pairs: [string, string][]): ProjectDef {
  const kept = project.wires.filter((w) => !(w.auto && (partOf(w.from) === ownerId || partOf(w.to) === ownerId)));
  const added: WireDef[] = pairs.map(([from, to]) => ({ from, to, auto: true }));
  const same = kept.length + added.length === project.wires.length && added.every((a) => project.wires.some((w) => w.auto && w.from === a.from && w.to === a.to));
  return same ? project : { ...project, wires: [...kept, ...added] };
}

export function removeWire(project: ProjectDef, index: number): ProjectDef {
  return { ...project, wires: project.wires.filter((_, i) => i !== index) };
}

export function newProject(boardType: string): ProjectDef {
  return addPart({ version: 1, parts: [], wires: [], sketches: {} }, { type: boardType, x: 0, y: 0 });
}
