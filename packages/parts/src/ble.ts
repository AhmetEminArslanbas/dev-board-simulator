import {
  FADE_MARGIN_DB,
  Part,
  PartInputAction,
  PartState,
  RadioFrame,
  RadioNode,
  ScheduledEvent,
  Simulation,
  mulberry32,
  ms,
  t,
} from '@sim/core';

/** GATT characteristic property bits (the values the arduino-esp32 Bluedroid `BLECharacteristic::PROPERTY_*` use). */
export const BLE_PROP_READ = 0x01;
export const BLE_PROP_WRITE = 0x02;
export const BLE_PROP_NOTIFY = 0x04;
export const BLE_PROP_BROADCAST = 0x08;
export const BLE_PROP_INDICATE = 0x10;
export const BLE_PROP_WRITE_NR = 0x20;

/** Client characteristic configuration (CCCD) bits. */
export const BLE_SUB_NOTIFY = 1;
export const BLE_SUB_INDICATE = 2;

/** ATT_MTU before any exchange; a notification then carries 20 bytes. */
export const BLE_DEFAULT_MTU = 23;
/** MTU a phone asks for in its exchange request (typical Android/iOS value). */
export const BLE_PHONE_MTU = 247;
export const BLE_CONN_INTERVAL = ms(30);
/** Both sides transmit 0 dBm; the receivers hear down to -90 dBm. */
export const BLE_TX_POWER_DBM = 0;
export const BLE_SENSITIVITY_DBM = -90;
/** First advertising channel (37); the whole link is modelled on this frequency for the path loss. */
const BLE_FREQ_MHZ = 2402;

const SCAN_INTERVAL = ms(500);
const CONNECT_DELAY = 2 * BLE_CONN_INTERVAL;
const DISCOVERY_DELAY = 4 * BLE_CONN_INTERVAL;
const MONITOR_INTERVAL = ms(100);
const SUPERVISION_TIMEOUT = ms(1000);
/** The phone only complains about a missing device after it has looked for this long. */
const NO_DEVICE_AFTER = ms(5000);
const INBOX_LINES = 10;
const UUID_BASE_SUFFIX = '-0000-1000-8000-00805f9b34fb';

export interface BleGattDescriptor {
  uuid: string;
  value: Uint8Array;
}

export interface BleGattCharacteristic {
  /** Identifies the characteristic on both sides of the link (the simulator's attribute handle). */
  handle: number;
  /** Canonical lower case 128-bit text. */
  uuid: string;
  props: number;
  value: Uint8Array;
  descriptors: BleGattDescriptor[];
}

export interface BleGattService {
  uuid: string;
  characteristics: BleGattCharacteristic[];
}

/** The client end of a link, as the peripheral sees it. */
export interface BleCentral {
  readonly id: string;
  /** A notification or indication reached the central (already delayed by the connection interval). */
  onNotification(handle: number, data: Uint8Array, indication: boolean): void;
  /** The peripheral dropped the link. */
  onLinkLost(): void;
}

/** A GATT server that advertises and accepts one link at a time (an ESP32 board). */
export interface BleDevice extends RadioNode {
  readonly bleName: string;
  /** 12 hex digits. */
  readonly bleAddress: string;
  /** Advertising right now: started and not connected. */
  readonly isAdvertising: boolean;
  readonly advertisedServices: readonly string[];
  readonly gatt: readonly BleGattService[];
  /** Takes the link; returns the negotiated ATT MTU, or null when the device does not advertise. */
  acceptConnection(central: BleCentral, requestedMtu: number): number | null;
  dropConnection(central: BleCentral): void;
  writeValue(central: BleCentral, handle: number, data: Uint8Array): boolean;
  readValue(central: BleCentral, handle: number): Uint8Array | null;
  subscribe(central: BleCentral, handle: number, flags: number): boolean;
}

/** A part that carries a BLE device without being one itself (an ESP32 board). */
export interface BleHost {
  readonly bleDevice?: BleDevice;
}

export function* listBleDevices(sim: Simulation): Iterable<BleDevice> {
  for (const part of sim.parts.values()) {
    const device = (part as Part & BleHost).bleDevice;
    if (device) yield device;
  }
}

function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Over-the-air address of a central, derived from its id (the firmware reports it on connect). */
export function bleCentralAddress(id: string): Uint8Array {
  const h = hashText(id);
  return new Uint8Array([0x5c, 0x0a, 0x5b, (h >> 16) & 0xff, (h >> 8) & 0xff, h & 0xff]);
}

/** 16 bytes, most significant first, as canonical lower case text. */
export function bleUuidFromBytes(bytes: Uint8Array): string {
  const hex = [...bytes.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Accepts "2a37", "0x2A37", "0000180f-0000-1000-8000-00805f9b34fb" and any 128-bit text; returns canonical 128-bit text. */
export function normalizeBleUuid(text: string): string {
  const t = text.trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{4}$/.test(t)) return `0000${t}${UUID_BASE_SUFFIX}`;
  if (/^[0-9a-f]{8}$/.test(t)) return `${t}${UUID_BASE_SUFFIX}`;
  return t;
}

/** "180f" for a Bluetooth SIG 16-bit UUID, the full text otherwise. */
export function shortBleUuid(uuid: string): string {
  return uuid.startsWith('0000') && uuid.endsWith(UUID_BASE_SUFFIX) ? uuid.slice(4, 8) : uuid;
}

/** Text when every byte prints, hex otherwise (like the raw view of a BLE scanner app). */
export function formatBleValue(bytes: Uint8Array | undefined): string {
  if (!bytes || !bytes.length) return '';
  const printable = [...bytes].every((b) => (b >= 0x20 && b < 0x7f) || b === 0x0a || b === 0x0d || b === 0x09);
  if (printable) return new TextDecoder().decode(bytes).replace(/[\r\n]+$/, '');
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ');
}

const PROP_NAMES: [number, string][] = [
  [BLE_PROP_READ, 'read'],
  [BLE_PROP_WRITE, 'write'],
  [BLE_PROP_WRITE_NR, 'write-nr'],
  [BLE_PROP_NOTIFY, 'notify'],
  [BLE_PROP_INDICATE, 'indicate'],
  [BLE_PROP_BROADCAST, 'broadcast'],
];

export const blePropNames = (props: number): string[] => PROP_NAMES.filter(([bit]) => props & bit).map(([, name]) => name);

/**
 * One direction of a link: every transfer waits for a connection event, 10-30 ms for the default 30 ms interval, and
 * transfers stay in order.
 */
export class BleLinkDelay {
  private lastAt = 0;
  private readonly random: () => number;

  constructor(
    private readonly sim: Simulation,
    seed: string,
  ) {
    this.random = mulberry32(hashText(seed));
  }

  schedule(callback: () => void): ScheduledEvent {
    const latency = BLE_CONN_INTERVAL / 3 + this.random() * ((2 * BLE_CONN_INTERVAL) / 3);
    this.lastAt = Math.max(this.sim.now + latency, this.lastAt);
    return this.sim.scheduleAt(this.lastAt, callback);
  }
}

export interface BlePhoneOptions {
  /** Connect only to a device that advertises this name (empty: the nearest advertising device). */
  targetName?: string;
  extraDistance?: number;
}

/**
 * Virtual BLE phone (central). Connects to the nearest advertising device in range (optionally by name), asks for an MTU
 * of 247, discovers the GATT table, subscribes to every notifiable characteristic, shows what arrives (last 10 lines) and
 * writes typed text to the first writable characteristic (the RX characteristic of a Nordic UART service). Text longer than
 * the payload of one write is split like a phone app does. Not modelled: pairing/bonding, several devices at once, long reads.
 */
export class BlePhone extends Part implements RadioNode, BleCentral {
  extraDistanceM: number;
  readonly rxSensitivityDbm = BLE_SENSITIVITY_DBM;

  private readonly targetName: string;
  private device: BleDevice | null = null;
  private mtu = BLE_DEFAULT_MTU;
  private services: BleGattService[] = [];
  private known = new Map<number, Uint8Array>();
  private lines: string[] = [];
  private dropped = 0;
  private receivedBytes = 0;
  private sentBytes = 0;
  /** Bumped on every link change so callbacks of an old link are ignored. */
  private linkId = 0;
  private scanStart = 0;
  private scanTimer: ScheduledEvent | null = null;
  private connectTimer: ScheduledEvent | null = null;
  private monitorTimer: ScheduledEvent | null = null;
  private lossTimer: ScheduledEvent | null = null;
  private toDevice!: BleLinkDelay;
  private fromDevice!: BleLinkDelay;

  constructor(id: string, options: BlePhoneOptions = {}) {
    super(id, 'ble-phone');
    this.targetName = options.targetName ?? '';
    this.extraDistanceM = options.extraDistance ?? 0;
  }

  canReceive(_frame: RadioFrame): boolean {
    return false;
  }

  receive(): void {}

  protected onAttach(): void {
    this.toDevice = new BleLinkDelay(this.sim, `${this.id}>`);
    this.fromDevice = new BleLinkDelay(this.sim, `${this.id}<`);
    this.scanStart = this.sim.now;
    this.armScan();
  }

  // --- scanning and connecting ---

  private armScan(): void {
    if (this.scanTimer || this.device || this.connectTimer) return;
    this.scanTimer = this.sim.schedule(SCAN_INTERVAL, () => {
      this.scanTimer = null;
      this.scan();
      this.armScan();
    });
  }

  private inRange(device: BleDevice): boolean {
    return this.sim.radio.rssiDbm(device, this, BLE_TX_POWER_DBM, BLE_FREQ_MHZ) >= BLE_SENSITIVITY_DBM + FADE_MARGIN_DB;
  }

  private scan(): void {
    if (this.device || this.connectTimer) return;
    const advertising = [...listBleDevices(this.sim)].filter((d) => d.isAdvertising);
    const matching = advertising.filter((d) => !this.targetName || d.bleName === this.targetName);
    const reachable = matching.filter((d) => this.inRange(d)).sort((a, b) => this.sim.radio.distanceM(a, this) - this.sim.radio.distanceM(b, this));
    if (reachable.length) {
      const target = reachable[0];
      this.connectTimer = this.sim.schedule(CONNECT_DELAY, () => this.finishConnect(target));
    } else if (this.sim.now - this.scanStart >= NO_DEVICE_AFTER) {
      this.diagnoseScan(advertising, matching);
    }
  }

  private diagnoseScan(advertising: BleDevice[], matching: BleDevice[]): void {
    if (!matching.length) {
      const seen = advertising.map((d) => `${d.id} = "${d.bleName}"`).join(', ');
      this.warn(
        'ble-no-adv',
        advertising.length
          ? t(
              `Sanal telefon "${this.targetName}" adlı bir BLE cihazı arıyor ama reklam yapanlar farklı adda: ${seen}.`,
              `Virtual phone is looking for a BLE device named "${this.targetName}", but advertising devices have different names: ${seen}.`,
            )
          : t(
              'Sanal telefon çevredeki BLE cihazını arıyor ama reklam yapan bir cihaz yok.',
              'Virtual phone is scanning for a nearby BLE device, but no device is advertising.',
            ),
        advertising.length
          ? t(
              `Telefonun "Aranacak cihaz adı" ayarını BLEDevice::init'teki adla eşle ya da boş bırak.`,
              'Match the phone\'s "Target device name" setting to the name in BLEDevice::init, or leave it empty.',
            )
          : t(
              'Sketch\'te BLEDevice::init("ad") çağır, ardından BLEDevice::startAdvertising() (ya da pServer->getAdvertising()->start()) ile reklamı başlat.',
              'Call BLEDevice::init("name") in the sketch, then start advertising with BLEDevice::startAdvertising() (or pServer->getAdvertising()->start()).',
            ),
      );
      return;
    }
    const nearest = matching[0];
    this.warnRange(
      nearest,
      t(
        `Sanal telefon ${nearest.id} cihazını duyuyor ama menzil dışında (${this.sim.radio.distanceM(nearest, this).toFixed(0)} m).`,
        `Virtual phone hears ${nearest.id}, but it is out of range (${this.sim.radio.distanceM(nearest, this).toFixed(0)} m).`,
      ),
    );
  }

  private warnRange(device: BleDevice, message: string): void {
    this.warn(
      'ble-range',
      message,
      t(
        `BLE menzili yaklaşık 40 m'dir (0 dBm, yol kaybı üssü 2,7). Parçaları tuvalde yaklaştır ya da "Ek mesafe" değerini azalt (şu an ${this.id}: ${this.extraDistanceM} m, ${device.id}: ${device.extraDistanceM} m).`,
        `BLE range is about 40 m (0 dBm, path-loss exponent 2.7). Move the parts closer on the canvas or reduce "Extra distance" (currently ${this.id}: ${this.extraDistanceM} m, ${device.id}: ${device.extraDistanceM} m).`,
      ),
    );
  }

  private warn(key: string, message: string, hint: string): void {
    this.sim.circuit.warn(`${this.id}:${key}`, message, 'warning', { partId: this.id, hint });
  }

  private finishConnect(device: BleDevice): void {
    this.connectTimer = null;
    const mtu = device.isAdvertising && this.inRange(device) ? device.acceptConnection(this, BLE_PHONE_MTU) : null;
    if (mtu === null) {
      this.armScan();
      return;
    }
    this.device = device;
    this.mtu = mtu;
    this.linkId++;
    const linkId = this.linkId;
    this.sim.schedule(DISCOVERY_DELAY, () => {
      if (linkId === this.linkId) this.discover(device);
    });
    this.armMonitor();
  }

  private discover(device: BleDevice): void {
    this.services = device.gatt.map((s) => ({
      ...s,
      characteristics: s.characteristics.map((c) => ({ ...c, descriptors: [...c.descriptors], value: new Uint8Array() })),
    }));
    const linkId = this.linkId;
    for (const service of this.services) {
      for (const char of service.characteristics) {
        const flags = char.props & BLE_PROP_NOTIFY ? BLE_SUB_NOTIFY : char.props & BLE_PROP_INDICATE ? BLE_SUB_INDICATE : 0;
        if (!flags) continue;
        this.toDevice.schedule(() => {
          if (linkId === this.linkId) device.subscribe(this, char.handle, flags);
        });
      }
    }
  }

  // --- link supervision ---

  private armMonitor(): void {
    this.monitorTimer = this.sim.schedule(MONITOR_INTERVAL, () => {
      this.monitorTimer = null;
      const device = this.device;
      if (!device) return;
      if (!this.inRange(device)) {
        if (!this.lossTimer) this.lossTimer = this.sim.schedule(SUPERVISION_TIMEOUT, () => this.superviseLost(device));
      } else if (this.lossTimer) {
        this.sim.cancel(this.lossTimer);
        this.lossTimer = null;
      }
      this.armMonitor();
    });
  }

  private superviseLost(device: BleDevice): void {
    this.lossTimer = null;
    this.warnRange(
      device,
      t(
        `Sanal telefonun ${device.id} ile bağlantısı koptu: sinyal menzil dışına düştü (${this.sim.radio.distanceM(device, this).toFixed(0)} m).`,
        `Virtual phone lost connection to ${device.id}: signal dropped out of range (${this.sim.radio.distanceM(device, this).toFixed(0)} m).`,
      ),
    );
    device.dropConnection(this);
    this.endLink();
  }

  onLinkLost(): void {
    this.endLink();
  }

  private endLink(): void {
    this.linkId++;
    this.sim.cancel(this.monitorTimer);
    this.sim.cancel(this.lossTimer);
    this.monitorTimer = this.lossTimer = null;
    this.device = null;
    this.services = [];
    this.known.clear();
    this.scanStart = this.sim.now;
    this.armScan();
  }

  // --- data ---

  onNotification(handle: number, data: Uint8Array): void {
    if (!this.device) return;
    this.known.set(handle, data);
    this.receivedBytes += data.length;
    this.addLine(formatBleValue(data));
  }

  private addLine(line: string): void {
    this.lines.push(line);
    this.lines = this.lines.slice(-INBOX_LINES);
  }

  private findChars(match: (c: BleGattCharacteristic) => boolean): BleGattCharacteristic[] {
    return this.services.flatMap((s) => s.characteristics).filter(match);
  }

  /** Writes `text` to the first writable characteristic, split into pieces that fit one ATT write. */
  private sendText(text: string): void {
    const device = this.device;
    const target = this.findChars((c) => (c.props & (BLE_PROP_WRITE | BLE_PROP_WRITE_NR)) !== 0)[0];
    if (!device || !target || !text) {
      this.dropped++;
      return;
    }
    const bytes = new TextEncoder().encode(text);
    const size = Math.max(1, this.mtu - 3);
    const linkId = this.linkId;
    for (let i = 0; i < bytes.length; i += size) {
      const piece = bytes.slice(i, i + size);
      this.sentBytes += piece.length;
      this.toDevice.schedule(() => {
        if (linkId === this.linkId) device.writeValue(this, target.handle, piece);
      });
    }
  }

  /** "*" reads every readable characteristic, otherwise the UUID ("2a37" or any prefix of the long form) selects it. */
  private readText(text: string): void {
    const device = this.device;
    const wanted = normalizeBleUuid(text);
    const chars = this.findChars((c) => (c.props & BLE_PROP_READ) !== 0 && (text.trim() === '*' || c.uuid === wanted || c.uuid.startsWith(wanted)));
    if (!device || !chars.length) {
      this.addLine(t(`R: ${text.trim()} yok`, `R: ${text.trim()} not found`));
      return;
    }
    const linkId = this.linkId;
    for (const char of chars) {
      this.toDevice.schedule(() => {
        if (linkId !== this.linkId) return;
        const value = device.readValue(this, char.handle);
        if (!value) return;
        this.fromDevice.schedule(() => {
          if (linkId !== this.linkId) return;
          this.known.set(char.handle, value);
          this.receivedBytes += value.length;
          this.addLine(`R ${shortBleUuid(char.uuid)}: ${formatBleValue(value)}`);
        });
      });
    }
  }

  handleInput(action: PartInputAction, value?: number, key?: string, text?: string): void {
    if (action === 'text' && text !== undefined) {
      if (key === 'send') this.sendText(text);
      else if (key === 'read') this.readText(text);
    } else if (action === 'set' && key === 'extraDistance' && value !== undefined) {
      this.extraDistanceM = Math.min(2000, Math.max(0, value));
    }
  }

  getState(): PartState {
    return {
      connected: this.device !== null,
      peer: this.device?.id ?? null,
      deviceName: this.device?.bleName ?? '',
      mtu: this.device ? this.mtu : 0,
      services: this.services.map((s) => ({
        uuid: shortBleUuid(s.uuid),
        characteristics: s.characteristics.map((c) => ({
          uuid: shortBleUuid(c.uuid),
          props: blePropNames(c.props),
          value: formatBleValue(this.known.get(c.handle)),
        })),
      })),
      lines: this.lines.slice(-INBOX_LINES),
      sentBytes: this.sentBytes,
      receivedBytes: this.receivedBytes,
      dropped: this.dropped,
      extraDistance: this.extraDistanceM,
    };
  }
}
