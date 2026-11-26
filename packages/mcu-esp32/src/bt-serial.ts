import { RadioPosition, ScheduledEvent, ms, t } from '@sim/core';
import { BtEndpoint, formatAddress, listBtEndpoints } from '@sim/parts';
import {
  MBOX_OP_BT_CONNECT,
  MBOX_OP_BT_DISCONNECT,
  MBOX_OP_BT_INIT,
  MBOX_OP_BT_PIN,
  MBOX_OP_BT_POLL,
  MBOX_OP_BT_SEND,
  MailboxReply,
  PENDING_BT,
  WifiWarning,
} from './mailbox';

/** What a phone or module assumes when the sketch never calls `setPin`. */
const DEFAULT_PIN = '1234';
const DEFAULT_NAME = 'ESP32';
const MAX_QUEUED_EVENTS = 256;
/** Slaves check now and then why a master that looks for a connection does not get one. */
const DIAGNOSE_INTERVAL = ms(2500);
const EVENT_LINKED = 1;
const EVENT_UNLINKED = 2;
const EVENT_DATA = 3;

export interface BtSerialOwner {
  readonly id: string;
  readonly canvasPosition: RadioPosition;
}

interface ConnectTarget {
  kind: 'name' | 'address';
  /** The name, or the 12 hex digits of the address (lower case). */
  value: string;
}

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (text: string): number[] => (text.match(/../g) ?? []).map((pair) => parseInt(pair, 16));

/** Bluetooth Classic address of a board: the base MAC plus 2, like the real chip. */
export function boardBtAddress(mac: Uint8Array): string {
  const bt = Uint8Array.from(mac);
  bt[5] = (bt[5] + 2) & 0xff;
  return hex(bt);
}

/**
 * Bluetooth Classic (SPP) endpoint of one ESP32 board (firmware side: `firmware/libraries/BluetoothSerial`). It is not a
 * simulation part: the board hosts it (`btEndpoint`) and `listBtEndpoints` finds it, so phones and HC-05/06 modules link
 * to it like to any other endpoint. The firmware drives it through the mailbox and learns about links and received bytes by
 * polling events; `notify` raises PENDING_BT whenever one is waiting. The classic chip only: the ESP32-C3 has no Bluetooth
 * Classic, so `begin` fails there.
 */
export class Esp32BtSerial extends BtEndpoint {
  private enabled = false;
  private master = false;
  private name = DEFAULT_NAME;
  /** null until the sketch calls `setPin`. */
  private sketchPin: string | null = null;
  private target: ConnectTarget | null = null;
  private events: Uint8Array[] = [];
  private diagnoseTimer: ScheduledEvent | null = null;

  constructor(
    private readonly owner: BtSerialOwner,
    mac: Uint8Array,
    private readonly classic: boolean,
    private readonly notify: (bits: number) => void,
    private readonly warn: (warning: WifiWarning) => void,
    extraDistance = 0,
  ) {
    super(`${owner.id}.bt`, 'esp32-bt', '', extraDistance, boardBtAddress(mac));
    // The radio sits where the board is on the canvas, even when the board is moved later.
    Object.defineProperty(this, 'canvasPosition', { get: () => owner.canvasPosition });
  }

  get btPin(): string {
    return this.sketchPin ?? DEFAULT_PIN;
  }

  get btName(): string {
    return this.enabled ? this.name : '';
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  isAvailableSlave(): boolean {
    return this.enabled && !this.master && this.peer === null;
  }

  protected get scanning(): boolean {
    return this.enabled && this.master && this.target !== null;
  }

  protected canInitiateTo(slave: BtEndpoint): boolean {
    return this.matchesTarget(slave) && slave.btPin === this.btPin;
  }

  private matchesTarget(endpoint: BtEndpoint): boolean {
    const target = this.target;
    if (!target) return false;
    return target.kind === 'name' ? endpoint.btName === target.value : endpoint.btAddress === target.value;
  }

  protected onLinked(): void {
    this.target = null;
    this.sim.cancel(this.diagnoseTimer);
    this.diagnoseTimer = null;
    if (this.enabled && this.peer) this.push(new Uint8Array([EVENT_LINKED, this.master ? 1 : 0, ...unhex(this.peer.btAddress)]));
  }

  protected onUnlinked(): void {
    if (!this.enabled) return;
    this.push(new Uint8Array([EVENT_UNLINKED]));
    this.armDiagnose();
  }

  protected onPeerBytes(bytes: number[]): void {
    if (this.enabled) this.push(new Uint8Array([EVENT_DATA, ...bytes]));
  }

  /** Power cycle: the link is dropped and Bluetooth is off until the firmware calls `begin` again. */
  reset(): void {
    this.enabled = false;
    this.master = false;
    this.name = DEFAULT_NAME;
    this.sketchPin = null;
    this.target = null;
    this.stopDiagnose();
    this.unlink();
    this.events = [];
    this.rxBytes = this.txBytes = 0;
  }

  handle(op: number, tx: Uint8Array): MailboxReply {
    switch (op) {
      case MBOX_OP_BT_INIT:
        return this.init(tx);
      case MBOX_OP_BT_SEND:
        return { status: this.send(tx) };
      case MBOX_OP_BT_POLL: {
        const event = this.events.shift();
        return event ? { status: 1, rx: event } : { status: 0 };
      }
      case MBOX_OP_BT_CONNECT:
        return this.connect(tx);
      case MBOX_OP_BT_DISCONNECT:
        this.target = null;
        this.unlink();
        return { status: 0 };
      case MBOX_OP_BT_PIN:
        this.sketchPin = decode(tx);
        return { status: 0 };
      default:
        return { status: -1 };
    }
  }

  getState(): Record<string, unknown> {
    return {
      enabled: this.enabled,
      master: this.master,
      name: this.name,
      address: formatAddress(this.btAddress),
      connected: this.connected,
      peer: this.peer?.id ?? null,
      rxBytes: this.rxBytes,
      txBytes: this.txBytes,
    };
  }

  private init(tx: Uint8Array): MailboxReply {
    if (tx[0] !== 1) {
      this.enabled = false;
      this.target = null;
      this.stopDiagnose();
      this.unlink();
      this.events = [];
      return { status: 0 };
    }
    if (!this.classic) {
      this.reject();
      return { status: 1 };
    }
    this.enabled = true;
    this.master = tx[1] === 1;
    this.name = decode(tx.subarray(2)) || DEFAULT_NAME;
    this.events = [];
    this.armDiagnose();
    return { status: 0 };
  }

  private reject(): void {
    this.warn({
      key: 'bt-unsupported',
      level: 'warning',
      message: t(
        'ESP32-C3 Bluetooth Classic (BluetoothSerial) desteklemez; SerialBT.begin() false döndürdü.',
        'ESP32-C3 does not support Bluetooth Classic (BluetoothSerial); SerialBT.begin() returned false.',
      ),
      hint: t(
        'Bluetooth LE kullan (BLEDevice kütüphanesi) ya da kartı klasik ESP32 DevKit ile değiştir.',
        'Use Bluetooth LE (BLEDevice library) or switch the board to a classic ESP32 DevKit.',
      ),
    });
  }

  private send(tx: Uint8Array): number {
    if (!this.enabled || !this.peer || !tx.length) return 0;
    this.sendToPeer(Array.from(tx));
    return tx.length;
  }

  private push(event: Uint8Array): void {
    if (this.events.length >= MAX_QUEUED_EVENTS) return;
    this.events.push(event);
    this.notify(PENDING_BT);
  }

  // --- master: connect(name | address) ---

  private connect(tx: Uint8Array): MailboxReply {
    if (!this.enabled || !this.master) {
      this.warn({
        key: 'bt-not-master',
        level: 'warning',
        message: this.enabled
          ? t(
              'SerialBT.connect() çağrıldı ama Bluetooth ana (master) modda başlatılmadı.',
              'SerialBT.connect() was called, but Bluetooth was not started in master mode.',
            )
          : t(
              'SerialBT.connect() çağrıldı ama Bluetooth başlatılmadı.',
              'SerialBT.connect() was called, but Bluetooth has not been started.',
            ),
        hint: t(
          'Bağlanmadan önce SerialBT.begin("ad", true) çağır; ikinci parametre true master modu açar.',
          'Call SerialBT.begin("name", true) before connecting; the second parameter true enables master mode.',
        ),
      });
      return { status: 1 };
    }
    const byName = tx[0] === 0;
    const target: ConnectTarget = byName ? { kind: 'name', value: decode(tx.subarray(1)) } : { kind: 'address', value: hex(tx.subarray(1, 7)) };
    if (!this.checkTarget(target)) return { status: 1 };
    this.unlink();
    this.target = target;
    this.refreshScan();
    return { status: 0 };
  }

  /** Looks for `target` among the other endpoints and explains why it cannot be reached. */
  private checkTarget(target: ConnectTarget): boolean {
    const probe = this.target;
    this.target = target;
    const found = [...listBtEndpoints(this.sim)].find((e) => e !== this && this.matchesTarget(e));
    this.target = probe;
    const label = target.kind === 'name' ? `"${target.value}"` : formatAddress(target.value);
    if (!found) {
      const known = [...listBtEndpoints(this.sim)]
        .filter((e) => e !== this && e.btName)
        .map((e) => `${e.id} = "${e.btName}" (${formatAddress(e.btAddress)})`)
        .join(', ');
      this.warn({
        key: `bt-notfound-${target.value}`,
        level: 'warning',
        message: t(
          `Bluetooth: ${label} ile eşleşen bir cihaz yok; SerialBT.connect() false döndürdü.`,
          `Bluetooth: no device matches ${label}; SerialBT.connect() returned false.`,
        ),
        hint: t(
          `Simülasyondaki Bluetooth modülleri: ${known || 'yok'}. Sketch'teki ad ya da adres bunlardan biri olmalı; HC-05 adını AT+NAME ile, HC-06 adını AT+NAMExxx ile değiştirebilirsin.`,
          `Bluetooth modules in the simulation: ${known || 'none'}. The name or address in your sketch must match one of them; you can change HC-05 name with AT+NAME and HC-06 name with AT+NAMExxx.`,
        ),
      });
      return false;
    }
    if (found.btPin !== this.btPin) {
      this.warnPin(this, found);
      return false;
    }
    if (!found.isAvailableSlave()) {
      this.warn({
        key: `bt-unavailable-${found.id}`,
        level: 'warning',
        message: t(
          `Bluetooth: ${found.id} şu an bağlantı kabul etmiyor.`,
          `Bluetooth: ${found.id} is not accepting connections right now.`,
        ),
        hint: t(
          `${found.id} kapalı, AT modunda, ana (master) rolünde ya da başka bir cihaza bağlı olabilir; besleme ve rolünü kontrol et.`,
          `${found.id} may be powered off, in AT mode, in master role, or already connected to another device; check its power supply and role.`,
        ),
      });
      return false;
    }
    if (!this.inRange(found)) {
      this.warnRange(found);
      return false;
    }
    return true;
  }

  // --- slave: why does a master not connect? ---

  private armDiagnose(): void {
    if (this.diagnoseTimer || !this.isAvailableSlave()) return;
    this.diagnoseTimer = this.sim.schedule(DIAGNOSE_INTERVAL, () => {
      this.diagnoseTimer = null;
      this.diagnoseMasters();
      this.armDiagnose();
    });
  }

  private stopDiagnose(): void {
    if (!this.diagnoseTimer) return;
    this.sim.cancel(this.diagnoseTimer);
    this.diagnoseTimer = null;
  }

  private diagnoseMasters(): void {
    if (!this.isAvailableSlave()) return;
    for (const master of listBtEndpoints(this.sim)) {
      if (master === this || !master.isSeeking) continue;
      if (master.btPin !== this.btPin) this.warnPin(master, this);
      else if (!master.inRange(this)) this.warnRange(master);
    }
  }

  private warnPin(master: BtEndpoint, slave: BtEndpoint): void {
    const other = master === this ? slave : master;
    const howSet =
      this.sketchPin === null
        ? t(`sketch setPin çağırmadığı için varsayılan "${DEFAULT_PIN}"`, `default "${DEFAULT_PIN}" because the sketch did not call setPin`)
        : t(`sketch'te setPin ile "${this.sketchPin}"`, `"${this.sketchPin}" via setPin in the sketch`);
    this.warn({
      key: `bt-pin-${other.id}`,
      level: 'warning',
      message: t(
        `Bluetooth PIN uyuşmazlığı: ${master.id} PIN'i "${master.btPin}", ${slave.id} PIN'i "${slave.btPin}"; bağlantı kurulamadı.`,
        `Bluetooth PIN mismatch: ${master.id} PIN is "${master.btPin}", ${slave.id} PIN is "${slave.btPin}"; connection failed.`,
      ),
      hint: t(
        `Kartın PIN'i ${howSet}. SerialBT.setPin("${other.btPin}", ${other.btPin.length}) ile (begin'den önce) aynı PIN'i ver ya da ${other.id} parçasının PIN ayarını "${this.btPin}" yap.`,
        `The board's PIN is ${howSet}. Set the same PIN with SerialBT.setPin("${other.btPin}", ${other.btPin.length}) before begin(), or set ${other.id}'s PIN property to "${this.btPin}".`,
      ),
    });
  }

  private warnRange(master: BtEndpoint): void {
    const distance = this.sim.radio.distanceM(this, master);
    this.warn({
      key: `bt-range-${master.id}`,
      level: 'warning',
      message: t(
        `Bluetooth: ${master.id} menzil dışında (${distance.toFixed(0)} m); sınıf 2 radyo yaklaşık 10 m ulaşır.`,
        `Bluetooth: ${master.id} is out of range (${distance.toFixed(0)} m); Class 2 radio reaches about 10 m.`,
      ),
      hint: t(
        `Parçaları tuvalde yaklaştır ya da "Ek mesafe" değerini azalt (şu an ${this.owner.id}: ${this.extraDistanceM} m, ${master.id}: ${master.extraDistanceM} m).`,
        `Move the parts closer on the canvas or reduce "Extra distance" (currently ${this.owner.id}: ${this.extraDistanceM} m, ${master.id}: ${master.extraDistanceM} m).`,
      ),
    });
  }
}
