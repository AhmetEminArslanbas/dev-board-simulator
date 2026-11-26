import { Part, RadioFrame, RadioPosition, ScheduledEvent, ms, t } from '@sim/core';
import {
  BLE_DEFAULT_MTU,
  BLE_PROP_INDICATE,
  BLE_PROP_NOTIFY,
  BLE_PROP_READ,
  BLE_PROP_WRITE,
  BLE_PROP_WRITE_NR,
  BLE_SENSITIVITY_DBM,
  BLE_SUB_INDICATE,
  BLE_SUB_NOTIFY,
  BleCentral,
  BleDevice,
  BleGattCharacteristic,
  BleGattService,
  BleLinkDelay,
  bleCentralAddress,
  bleUuidFromBytes,
  shortBleUuid,
} from '@sim/parts';
import { boardBtAddress } from './bt-serial';
import {
  MBOX_OP_BLE_ADV,
  MBOX_OP_BLE_DISCONNECT,
  MBOX_OP_BLE_GATT_CHAR,
  MBOX_OP_BLE_GATT_CLEAR,
  MBOX_OP_BLE_GATT_SERVICE,
  MBOX_OP_BLE_INIT,
  MBOX_OP_BLE_MTU,
  MBOX_OP_BLE_NOTIFY,
  MBOX_OP_BLE_POLL,
  MBOX_OP_BLE_VALUE,
  MailboxReply,
  PENDING_BLE,
  WifiWarning,
} from './mailbox';

const MAX_QUEUED_EVENTS = 256;
const MAX_LOCAL_MTU = 517;
/** How long a sketch has to restart advertising after the link ended before it is reported. */
const READVERTISE_AFTER = ms(3000);
/** A phone subscribes within a few connection intervals; an earlier notify is not a sketch mistake. */
const SUBSCRIBE_GRACE = ms(1000);
const EVENT_CONNECTED = 1;
const EVENT_DISCONNECTED = 2;
const EVENT_WRITE = 3;
const EVENT_SUBSCRIBE = 4;
const EVENT_READ = 5;
/** HCI reasons: connection timeout, local host terminated. */
const REASON_TIMEOUT = 0x08;
const REASON_LOCAL = 0x16;
/** Most a mailbox event can carry. */
const MAX_EVENT_DATA = 512;

export interface BleOwner {
  readonly id: string;
  readonly canvasPosition: RadioPosition;
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/**
 * BLE peripheral (GATT server) of one ESP32 board (firmware side: `firmware/libraries/BLE`). Like `Esp32BtSerial` it is
 * not a simulation part: the board hosts it (`bleDevice`) and `listBleDevices` finds it, so a `BlePhone` can connect.
 * The firmware uploads the GATT table (clear, service, characteristic calls) when a service starts or advertising
 * starts and sends each `setValue`, so reads are answered here without waiting for the firmware; writes, subscription
 * changes, reads and link changes come back as events (poll, `PENDING_BLE`). Both ESP32 and ESP32-C3 have it.
 * One link at a time; like the real chip, advertising stops when a link is made and does not resume by itself.
 */
export class Esp32Ble extends Part implements BleDevice {
  extraDistanceM: number;
  readonly rxSensitivityDbm = BLE_SENSITIVITY_DBM;
  readonly bleAddress: string;

  private enabled = false;
  private name = '';
  /** The sketch started advertising and no link has stopped it since. */
  private advertising = false;
  private advertised: string[] = [];
  private table: BleGattService[] = [];
  private central: BleCentral | null = null;
  private mtu = BLE_DEFAULT_MTU;
  private localMtu = BLE_DEFAULT_MTU;
  private linkedAt = 0;
  private subscriptions = new Map<number, number>();
  private events: Uint8Array[] = [];
  private readonly warned = new Set<string>();
  private toCentral: BleLinkDelay | null = null;
  private linkId = 0;
  private readvertiseTimer: ScheduledEvent | null = null;
  private sentBytes = 0;
  private receivedBytes = 0;

  constructor(
    private readonly owner: BleOwner,
    mac: Uint8Array,
    private readonly notify: (bits: number) => void,
    private readonly warn: (warning: WifiWarning) => void,
    extraDistance = 0,
  ) {
    super(`${owner.id}.ble`, 'esp32-ble');
    this.bleAddress = boardBtAddress(mac);
    this.extraDistanceM = extraDistance;
    // The radio sits where the board is on the canvas, even when the board is moved later.
    Object.defineProperty(this, 'canvasPosition', { get: () => owner.canvasPosition });
  }

  canReceive(_frame: RadioFrame): boolean {
    return false;
  }

  receive(): void {}

  get bleName(): string {
    return this.enabled ? this.name : '';
  }

  get isAdvertising(): boolean {
    return this.enabled && this.advertising && this.central === null;
  }

  get advertisedServices(): readonly string[] {
    return this.advertised;
  }

  get gatt(): readonly BleGattService[] {
    return this.table;
  }

  get connected(): boolean {
    return this.central !== null;
  }

  /** Power cycle: the link is dropped and BLE is off until the firmware initialises it again. */
  reset(): void {
    this.dropLink(REASON_LOCAL, true);
    this.enabled = false;
    this.advertising = false;
    this.advertised = [];
    this.table = [];
    this.name = '';
    this.localMtu = BLE_DEFAULT_MTU;
    this.events = [];
    this.warned.clear();
    this.cancelReadvertise();
    this.sentBytes = this.receivedBytes = 0;
  }

  handle(op: number, tx: Uint8Array): MailboxReply {
    switch (op) {
      case MBOX_OP_BLE_INIT:
        return this.init(tx);
      case MBOX_OP_BLE_GATT_CLEAR:
        this.table = [];
        return { status: 0 };
      case MBOX_OP_BLE_GATT_SERVICE:
        if (tx.length < 16) return { status: -1 };
        this.table.push({ uuid: bleUuidFromBytes(tx), characteristics: [] });
        return { status: 0 };
      case MBOX_OP_BLE_GATT_CHAR:
        return { status: this.addCharacteristic(tx) ? 0 : -1 };
      case MBOX_OP_BLE_VALUE:
        return this.setValue(tx);
      case MBOX_OP_BLE_NOTIFY:
        return { status: this.notifyCentral(tx) };
      case MBOX_OP_BLE_POLL: {
        const event = this.events.shift();
        return event ? { status: 1, rx: event } : { status: 0 };
      }
      case MBOX_OP_BLE_ADV:
        return this.advertise(tx);
      case MBOX_OP_BLE_DISCONNECT:
        this.dropLink(REASON_LOCAL, true);
        return { status: 0 };
      case MBOX_OP_BLE_MTU:
        if (tx.length >= 2) this.localMtu = Math.min(MAX_LOCAL_MTU, Math.max(BLE_DEFAULT_MTU, tx[0] | (tx[1] << 8)));
        return { status: 0 };
      default:
        return { status: -1 };
    }
  }

  getState(): Record<string, unknown> {
    return {
      enabled: this.enabled,
      name: this.name,
      address: this.bleAddress,
      advertising: this.isAdvertising,
      connected: this.connected,
      peer: this.central?.id ?? null,
      mtu: this.central ? this.mtu : 0,
      subscribed: [...this.subscriptions.keys()],
      rxBytes: this.receivedBytes,
      txBytes: this.sentBytes,
    };
  }

  // --- firmware requests ---

  private init(tx: Uint8Array): MailboxReply {
    if (tx[0] !== 1) {
      this.reset();
      return { status: 0 };
    }
    this.enabled = true;
    this.name = decode(tx.subarray(1));
    this.events = [];
    return { status: 0 };
  }

  private addCharacteristic(tx: Uint8Array): boolean {
    const service = this.table[this.table.length - 1];
    if (!service || tx.length < 22) return false;
    const view = new DataView(tx.buffer, tx.byteOffset, tx.byteLength);
    const valueLength = view.getUint16(19, true);
    let at = 21 + valueLength;
    if (at >= tx.length) return false;
    const char: BleGattCharacteristic = {
      handle: view.getUint16(0, true),
      uuid: bleUuidFromBytes(tx.subarray(2, 18)),
      props: tx[18],
      value: tx.slice(21, at),
      descriptors: [],
    };
    for (let n = tx[at++]; n > 0 && at + 17 <= tx.length; n--) {
      const length = tx[at + 16];
      char.descriptors.push({ uuid: bleUuidFromBytes(tx.subarray(at, at + 16)), value: tx.slice(at + 17, at + 17 + length) });
      at += 17 + length;
    }
    service.characteristics.push(char);
    return true;
  }

  private find(handle: number): BleGattCharacteristic | undefined {
    for (const service of this.table) {
      const char = service.characteristics.find((c) => c.handle === handle);
      if (char) return char;
    }
    return undefined;
  }

  private setValue(tx: Uint8Array): MailboxReply {
    const char = tx.length >= 2 ? this.find(tx[0] | (tx[1] << 8)) : undefined;
    if (char) char.value = tx.slice(2);
    return { status: char ? 0 : 1 };
  }

  /** Status 0 = handed to the link, 1 = nobody can receive it. */
  private notifyCentral(tx: Uint8Array): number {
    const char = tx.length >= 3 ? this.find(tx[0] | (tx[1] << 8)) : undefined;
    const central = this.central;
    if (!char || !central) return 1;
    const indicate = tx[2] === 1;
    const wanted = indicate ? BLE_SUB_INDICATE : BLE_SUB_NOTIFY;
    if (!((this.subscriptions.get(char.handle) ?? 0) & wanted)) {
      this.warnNoSubscriber(char);
      return 1;
    }
    const room = this.mtu - 3;
    const payload = char.value.length > room ? char.value.slice(0, room) : char.value.slice();
    if (payload.length < char.value.length) this.warnTruncated(char, payload.length);
    this.sentBytes += payload.length;
    const linkId = this.linkId;
    this.delay().schedule(() => {
      if (linkId === this.linkId) central.onNotification(char.handle, payload, indicate);
    });
    return 0;
  }

  private advertise(tx: Uint8Array): MailboxReply {
    if (tx[0] !== 1) {
      this.advertising = false;
      return { status: 0 };
    }
    this.advertising = true;
    this.advertised = [];
    for (let i = 0; i < (tx[1] ?? 0) && 2 + 16 * (i + 1) <= tx.length; i++) {
      this.advertised.push(bleUuidFromBytes(tx.subarray(2 + 16 * i, 18 + 16 * i)));
    }
    this.cancelReadvertise();
    return { status: 0 };
  }

  // --- link (BleDevice) ---

  acceptConnection(central: BleCentral, requestedMtu: number): number | null {
    if (!this.isAdvertising) return null;
    this.central = central;
    this.advertising = false;
    this.linkId++;
    this.linkedAt = this.sim.now;
    this.mtu = Math.min(requestedMtu, this.localMtu);
    this.subscriptions.clear();
    const event = new Uint8Array(9);
    event[0] = EVENT_CONNECTED;
    event.set(bleCentralAddress(central.id), 1);
    event[7] = this.mtu & 0xff;
    event[8] = this.mtu >> 8;
    this.push(event);
    return this.mtu;
  }

  dropConnection(central: BleCentral): void {
    if (central === this.central) this.dropLink(REASON_TIMEOUT, false);
  }

  writeValue(central: BleCentral, handle: number, data: Uint8Array): boolean {
    const char = this.find(handle);
    if (central !== this.central || !char || !(char.props & (BLE_PROP_WRITE | BLE_PROP_WRITE_NR))) return false;
    const value = data.slice(0, MAX_EVENT_DATA);
    char.value = value;
    this.receivedBytes += value.length;
    this.push(new Uint8Array([EVENT_WRITE, handle & 0xff, handle >> 8, ...value]));
    return true;
  }

  readValue(central: BleCentral, handle: number): Uint8Array | null {
    const char = this.find(handle);
    if (central !== this.central || !char || !(char.props & BLE_PROP_READ)) return null;
    this.push(new Uint8Array([EVENT_READ, handle & 0xff, handle >> 8]));
    return char.value.slice();
  }

  subscribe(central: BleCentral, handle: number, flags: number): boolean {
    const char = this.find(handle);
    if (central !== this.central || !char || !(char.props & (BLE_PROP_NOTIFY | BLE_PROP_INDICATE))) return false;
    if (flags) this.subscriptions.set(handle, flags);
    else this.subscriptions.delete(handle);
    this.push(new Uint8Array([EVENT_SUBSCRIBE, handle & 0xff, handle >> 8, flags]));
    return true;
  }

  private dropLink(reason: number, tellCentral: boolean): void {
    const central = this.central;
    if (!central) return;
    this.central = null;
    this.linkId++;
    this.subscriptions.clear();
    this.push(new Uint8Array([EVENT_DISCONNECTED, reason]));
    if (tellCentral) central.onLinkLost();
    this.armReadvertise();
  }

  // --- diagnostics ---

  private armReadvertise(): void {
    this.cancelReadvertise();
    if (!this.enabled) return;
    this.readvertiseTimer = this.sim.schedule(READVERTISE_AFTER, () => {
      this.readvertiseTimer = null;
      if (!this.enabled || this.central) return;
      if (this.advertising) return;
      this.warnOnce(
        'ble-readvertise',
        'warning',
        t(
          'BLE bağlantısı koptu ama reklam yeniden başlatılmadı; telefon bu kartı artık bulamaz.',
          'BLE connection dropped without restarting advertising; phones can no longer find this board.',
        ),
        t(
          'ESP32 bağlantı kurulunca reklamı durdurur ve kopunca kendiliğinden başlatmaz. BLEServerCallbacks::onDisconnect içinde pServer->startAdvertising() (ya da BLEDevice::startAdvertising()) çağır.',
          'ESP32 stops advertising when connected and does not restart it automatically on disconnect. Call pServer->startAdvertising() (or BLEDevice::startAdvertising()) inside BLEServerCallbacks::onDisconnect.',
        ),
      );
    });
  }

  private cancelReadvertise(): void {
    if (!this.readvertiseTimer) return;
    this.sim.cancel(this.readvertiseTimer);
    this.readvertiseTimer = null;
  }

  private warnNoSubscriber(char: BleGattCharacteristic): void {
    if (this.sim.now - this.linkedAt < SUBSCRIBE_GRACE) return;
    this.warnOnce(
      `ble-notify-nosub:${char.handle}`,
      'info',
      t(
        `notify() çağrıldı ama ${shortBleUuid(char.uuid)} karakteristiğine abone olan yok; veri hiçbir yere gitmedi.`,
        `notify() was called, but nothing is subscribed to characteristic ${shortBleUuid(char.uuid)}; data was not delivered.`,
      ),
      t(
        "İstemci önce karakteristiğin CCCD (0x2902) tanımlayıcısına yazıp bildirimleri açmalı. Sketch'te pCharacteristic->addDescriptor(new BLE2902()) olduğundan ve PROPERTY_NOTIFY verildiğinden emin ol; telefon yalnızca bildirim özelliği olan karakteristiklere abone olur.",
        'The client must first write to the characteristic CCCD (0x2902) descriptor to enable notifications. Make sure your sketch calls pCharacteristic->addDescriptor(new BLE2902()) and sets PROPERTY_NOTIFY; the phone only subscribes to characteristics with notify enabled.',
      ),
    );
  }

  private warnTruncated(char: BleGattCharacteristic, sent: number): void {
    this.warnOnce(
      'ble-mtu',
      'info',
      t(
        `${shortBleUuid(char.uuid)}: ${char.value.length} baytlık değer MTU ${this.mtu} yüzünden ${sent} bayta kırpılarak yollandı.`,
        `${shortBleUuid(char.uuid)}: ${char.value.length}-byte value was truncated to ${sent} bytes due to MTU ${this.mtu}.`,
      ),
      t(
        "Bir bildirim en çok MTU - 3 bayt taşır. BLEDevice::init'ten sonra BLEDevice::setMTU(517) çağır (telefon 247 ister, bildirim 244 bayta çıkar) ya da değeri parçalara böl.",
        'A notification carries at most MTU - 3 bytes. Call BLEDevice::setMTU(517) after BLEDevice::init (the phone requests 247, raising notifications to 244 bytes) or split the value into chunks.',
      ),
    );
  }

  private warnOnce(key: string, level: WifiWarning['level'], message: string, hint: string): void {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.warn({ key, level, message, hint });
  }

  // --- helpers ---

  private delay(): BleLinkDelay {
    if (!this.toCentral) this.toCentral = new BleLinkDelay(this.sim, `${this.owner.id}.ble>`);
    return this.toCentral;
  }

  private push(event: Uint8Array): void {
    if (this.events.length >= MAX_QUEUED_EVENTS) return;
    this.events.push(event);
    this.notify(PENDING_BLE);
  }
}
