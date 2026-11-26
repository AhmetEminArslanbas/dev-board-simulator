import { RadioFrame, RadioNode, RadioPosition, Simulation, t, us } from '@sim/core';
import { MBOX_OP_ESPNOW_INIT, MBOX_OP_ESPNOW_POLL, MBOX_OP_ESPNOW_SEND, MailboxReply, PENDING_ESPNOW, WifiWarning } from './mailbox';

/** Weakest ESP-NOW frame (1 Mbps) the receiver still decodes. */
export const ESPNOW_SENSITIVITY_DBM = -98;
const TX_POWER_DBM = 20;
const MAX_DATA_LEN = 250;
const MAX_QUEUED_EVENTS = 32;
/** Unicast frames are repeated like the MAC layer does when no ACK comes back. */
const MAX_ATTEMPTS = 3;
const EVENT_RECEIVED = 1;
const EVENT_SENT = 2;

const freqOf = (channel: number): number => 2407 + 5 * channel;
/** Preamble + header (192 us) and the 802.11 vendor action frame (43 bytes of overhead) at 1 Mbps. */
const airtimeNs = (dataLen: number): number => us(192 + (dataLen + 43) * 8);
const isBroadcast = (mac: Uint8Array): boolean => mac.every((b) => b === 0xff);
const sameMac = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
export const formatMac = (mac: Uint8Array): string =>
  [...mac].map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':');

/** What an ESP-NOW frame carries through `sim.radio`; `acked` tells the sender its unicast arrived. */
class EspNowPacket {
  acked = false;
  constructor(
    readonly src: Uint8Array,
    readonly dst: Uint8Array,
    readonly data: Uint8Array,
  ) {}
}

interface TxJob {
  dst: Uint8Array;
  channel: number;
  data: Uint8Array;
  attempts: number;
}

export interface EspNowOwner {
  readonly id: string;
  readonly canvasPosition: RadioPosition;
}

export interface EspNowStats {
  sent: number;
  received: number;
  lost: number;
}

/**
 * ESP-NOW radio of one ESP32 board (firmware side: `firmware/libraries/WiFi/src/EspNowSim.cpp`).
 * The firmware sends frames and polls events (received frames, send results) through the mailbox; `notify` raises
 * PENDING_ESPNOW whenever an event is waiting. Frames travel through `sim.radio` on 2407 + 5 * channel MHz.
 */
export class Esp32EspNow implements RadioNode {
  extraDistanceM: number;
  readonly rxSensitivityDbm = ESPNOW_SENSITIVITY_DBM;
  readonly stats: EspNowStats = { sent: 0, received: 0, lost: 0 };

  private enabled = false;
  private channel = 1;
  private registered = false;
  /** Bumped on reset so frames still on the air from the previous power cycle are ignored. */
  private epoch = 0;
  private events: Uint8Array[] = [];
  private queue: TxJob[] = [];
  private transmitting = false;

  /**
   * `boards` lists every ESP-NOW radio of the simulation (for the warnings); `warn` receives keys without the board id.
   */
  constructor(
    private readonly sim: Simulation,
    private readonly owner: EspNowOwner,
    readonly mac: Uint8Array,
    private readonly notify: (bits: number) => void,
    private readonly warn: (warning: WifiWarning) => void,
    private readonly boards: () => Iterable<Esp32EspNow>,
    extraDistance = 0,
  ) {
    this.extraDistanceM = extraDistance;
  }

  get id(): string {
    return this.owner.id;
  }

  get canvasPosition(): RadioPosition {
    return this.owner.canvasPosition;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  get currentChannel(): number {
    return this.channel;
  }

  canReceive(frame: RadioFrame): boolean {
    const packet = frame.payload;
    if (!this.enabled || !(packet instanceof EspNowPacket) || frame.freqMHz !== freqOf(this.channel)) return false;
    return isBroadcast(packet.dst) || sameMac(packet.dst, this.mac);
  }

  receive(frame: RadioFrame, rssiDbm: number): void {
    const packet = frame.payload as EspNowPacket;
    if (!isBroadcast(packet.dst)) packet.acked = true;
    if (this.events.length >= MAX_QUEUED_EVENTS) return;
    this.stats.received++;
    const header = [EVENT_RECEIVED, ...packet.src, ...packet.dst, Math.round(rssiDbm) & 0xff, packet.data.length & 0xff, packet.data.length >> 8];
    this.push(new Uint8Array([...header, ...packet.data]));
  }

  /** Power cycle: queues are dropped and the radio is off until the firmware calls esp_now_init again. */
  reset(): void {
    this.epoch++;
    this.enabled = false;
    this.events = [];
    this.queue = [];
    this.transmitting = false;
    this.stats.sent = this.stats.received = this.stats.lost = 0;
  }

  handle(op: number, tx: Uint8Array): MailboxReply {
    switch (op) {
      case MBOX_OP_ESPNOW_INIT:
        return this.init(tx);
      case MBOX_OP_ESPNOW_SEND:
        return this.send(tx);
      case MBOX_OP_ESPNOW_POLL: {
        const event = this.events.shift();
        return event ? { status: 1, rx: event } : { status: 0 };
      }
      default:
        return { status: -1 };
    }
  }

  private init(tx: Uint8Array): MailboxReply {
    const enabled = tx[0] === 1;
    if (!enabled && this.enabled) {
      this.epoch++;
      this.events = [];
      this.queue = [];
      this.transmitting = false;
    }
    this.enabled = enabled;
    this.channel = Math.min(13, Math.max(1, tx[1] || 1));
    if (enabled && !this.registered) {
      this.registered = true;
      this.sim.radio.register(this);
    }
    return { status: 0 };
  }

  private send(tx: Uint8Array): MailboxReply {
    const data = tx.slice(7);
    if (!this.enabled || tx.length < 7 || data.length === 0 || data.length > MAX_DATA_LEN) return { status: 1 };
    this.queue.push({ dst: tx.slice(0, 6), channel: Math.min(13, Math.max(1, tx[6])), data, attempts: 0 });
    this.pump();
    return { status: 0 };
  }

  private push(event: Uint8Array): void {
    this.events.push(event);
    this.notify(PENDING_ESPNOW);
  }

  /** One frame at a time: overlapping transmissions of the same radio would destroy each other. */
  private pump(): void {
    if (this.transmitting || !this.queue.length) return;
    this.transmitting = true;
    this.attempt(this.queue[0]);
  }

  private attempt(job: TxJob): void {
    const epoch = this.epoch;
    const packet = new EspNowPacket(this.mac, job.dst, job.data);
    const frame: RadioFrame = { freqMHz: freqOf(job.channel), dataRateBps: 1e6, txPowerDbm: TX_POWER_DBM, payload: packet };
    job.attempts++;
    this.sim.radio.transmit(this, frame, airtimeNs(job.data.length), () => {
      if (epoch === this.epoch) this.finish(job, packet.acked);
    });
  }

  private finish(job: TxJob, acked: boolean): void {
    const broadcast = isBroadcast(job.dst);
    if (!broadcast && !acked && job.attempts < MAX_ATTEMPTS) {
      this.attempt(job);
      return;
    }
    const ok = broadcast || acked;
    this.queue.shift();
    this.transmitting = false;
    this.stats.sent++;
    if (!ok) {
      this.stats.lost++;
      this.diagnose(job);
    }
    this.push(new Uint8Array([EVENT_SENT, ...job.dst, ok ? 0 : 1]));
    this.pump();
  }

  /** Explains a failed unicast: unknown MAC, target not listening, other channel or out of range. */
  private diagnose(job: TxJob): void {
    const mac = formatMac(job.dst);
    const key = mac.replace(/:/g, '').toLowerCase();
    const others = [...this.boards()].filter((board) => board !== this);
    const target = others.find((board) => sameMac(board.mac, job.dst));
    if (!target) {
      const known = others.map((board) => `${board.id} = ${formatMac(board.mac)}`).join(', ');
      this.warn({
        key: `espnow-nomac-${key}`,
        level: 'warning',
        message: t(
          `ESP-NOW: ${mac} MAC adresli bir kart simülasyonda yok; gönderim başarısız (Delivery fail).`,
          `ESP-NOW: no board with MAC address ${mac} exists in the simulation; transmission failed (Delivery fail).`,
        ),
        hint: t(
          `Simülasyondaki kartlar: ${known || 'başka ESP32 kartı yok'}. Sketch'teki alıcı MAC adresini bunlardan biriyle değiştir; kendi MAC'ini WiFi.macAddress() ile öğrenebilirsin.`,
          `Boards in the simulation: ${known || 'no other ESP32 boards'}. Replace the peer MAC address in your sketch with one of these; you can read a board's own MAC via WiFi.macAddress().`,
        ),
      });
    } else if (!target.enabled) {
      this.warn({
        key: `espnow-notinit-${key}`,
        level: 'warning',
        message: t(
          `ESP-NOW: ${target.id} (${mac}) ESP-NOW'u başlatmamış; paket dinlenmediği için ulaşmadı.`,
          `ESP-NOW: ${target.id} (${mac}) has not initialized ESP-NOW; packet was not received.`,
        ),
        hint: t(
          `${target.id} kartının sketch'inde WiFi.mode(WIFI_STA) ve esp_now_init() çağır, esp_now_register_recv_cb ile alıcı fonksiyonu kaydet.`,
          `In ${target.id}'s sketch, call WiFi.mode(WIFI_STA) and esp_now_init(), and register a receive callback with esp_now_register_recv_cb.`,
        ),
      });
    } else if (target.channel !== job.channel) {
      this.warn({
        key: `espnow-channel-${key}`,
        level: 'warning',
        message: t(
          `ESP-NOW: kanal uyuşmazlığı; ${this.id} ${job.channel}. kanaldan gönderiyor, ${target.id} ${target.channel}. kanalı dinliyor.`,
          `ESP-NOW: channel mismatch; ${this.id} is transmitting on channel ${job.channel}, while ${target.id} is listening on channel ${target.channel}.`,
        ),
        hint: t(
          'İki kart da aynı kanalda olmalı: WiFi.setChannel() ile aynı kanalı seç ya da eş (peer) kaydındaki channel değerini 0 (geçerli kanal) yap.',
          'Both boards must use the same channel: set the same channel with WiFi.setChannel() or set the peer channel field to 0 (current channel).',
        ),
      });
    } else {
      const rssi = this.sim.radio.rssiDbm(this, target, TX_POWER_DBM, freqOf(job.channel));
      if (rssi < ESPNOW_SENSITIVITY_DBM) {
        const distance = this.sim.radio.distanceM(this, target);
        this.warn({
          key: `espnow-range-${key}`,
          level: 'warning',
          message: t(
            `ESP-NOW: ${target.id} menzil dışında (${distance.toFixed(0)} m, sinyal ${rssi.toFixed(0)} dBm; alıcı en az ${ESPNOW_SENSITIVITY_DBM} dBm duyar).`,
            `ESP-NOW: ${target.id} is out of range (${distance.toFixed(0)} m, signal ${rssi.toFixed(0)} dBm; receiver sensitivity is ${ESPNOW_SENSITIVITY_DBM} dBm).`,
          ),
          hint: t(
            `Kartları tuvalde birbirine yaklaştır ya da "Ek mesafe" değerini azalt (şu an ${this.id}: ${this.extraDistanceM} m, ${target.id}: ${target.extraDistanceM} m).`,
            `Move the boards closer on the canvas or reduce "Extra distance" (currently ${this.id}: ${this.extraDistanceM} m, ${target.id}: ${target.extraDistanceM} m).`,
          ),
        });
      }
    }
  }
}
