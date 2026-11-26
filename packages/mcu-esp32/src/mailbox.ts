import { t } from '@sim/core';

/**
 * Simulator side of the firmware mailbox (QEMU `esp.sim-mbox`, firmware `SimSupport/src/sim_mbox.h`).
 * Keep the operation codes in sync with `sim_mbox.h`.
 */
export const MBOX_OP_MAC = 0x01;
export const MBOX_OP_WIFI_CONNECT = 0x10;
export const MBOX_OP_WIFI_STATE = 0x11;
export const MBOX_OP_WIFI_DISCONNECT = 0x12;
export const MBOX_OP_WIFI_SCAN = 0x13;
export const MBOX_OP_WIFI_AP = 0x14;
export const MBOX_OP_WIFI_IP = 0x15;
export const MBOX_OP_ESPNOW_INIT = 0x20;
export const MBOX_OP_ESPNOW_SEND = 0x21;
export const MBOX_OP_ESPNOW_POLL = 0x22;
/** Operations 0x20..0x2F belong to ESP-NOW. */
export const MBOX_OP_ESPNOW_LAST = 0x2f;
export const MBOX_OP_BT_INIT = 0x30;
export const MBOX_OP_BT_SEND = 0x31;
export const MBOX_OP_BT_POLL = 0x32;
export const MBOX_OP_BT_CONNECT = 0x33;
export const MBOX_OP_BT_DISCONNECT = 0x34;
export const MBOX_OP_BT_PIN = 0x35;
/** Operations 0x30..0x3F belong to Bluetooth Classic (BluetoothSerial). */
export const MBOX_OP_BT_FIRST = 0x30;
export const MBOX_OP_BT_LAST = 0x3f;
export const MBOX_OP_BLE_INIT = 0x40;
export const MBOX_OP_BLE_GATT_CLEAR = 0x41;
export const MBOX_OP_BLE_GATT_SERVICE = 0x42;
export const MBOX_OP_BLE_GATT_CHAR = 0x43;
export const MBOX_OP_BLE_VALUE = 0x44;
export const MBOX_OP_BLE_NOTIFY = 0x45;
export const MBOX_OP_BLE_POLL = 0x46;
export const MBOX_OP_BLE_ADV = 0x47;
export const MBOX_OP_BLE_DISCONNECT = 0x48;
export const MBOX_OP_BLE_MTU = 0x49;
/** Operations 0x40..0x4F belong to Bluetooth LE (BLE library, GATT server). */
export const MBOX_OP_BLE_FIRST = 0x40;
export const MBOX_OP_BLE_LAST = 0x4f;

/** Bits of the mailbox PENDING register. */
export const PENDING_WIFI = 1 << 0;
export const PENDING_ESPNOW = 1 << 1;
export const PENDING_BT = 1 << 2;
export const PENDING_BLE = 1 << 3;

/** Arduino `wl_status_t`. */
export const WL_IDLE_STATUS = 0;
export const WL_NO_SSID_AVAIL = 1;
export const WL_CONNECTED = 3;
export const WL_CONNECT_FAILED = 4;
export const WL_DISCONNECTED = 6;

/** Signal level at and below which an access point is out of reach. */
export const RSSI_OUT_OF_RANGE = -100;
/** Weakest signal a station still associates with. */
const RSSI_MIN_CONNECT = -90;

export interface MailboxReply {
  status: number;
  rx?: Uint8Array;
}

export interface AccessPoint {
  ssid: string;
  password: string;
  rssi: number;
  channel: number;
}

/** Virtual access points as "ssid:password;ssid2:password2" (empty password = open network). */
export function parseAccessPoints(text: string, firstRssi: number): AccessPoint[] {
  return text
    .split(';')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const colon = entry.indexOf(':');
      return {
        ssid: colon < 0 ? entry : entry.slice(0, colon),
        password: colon < 0 ? '' : entry.slice(colon + 1),
        rssi: i === 0 ? firstRssi : -55 - i * 9,
        channel: 1 + ((i * 5) % 11),
      };
    });
}

export interface WifiWarning {
  key: string;
  message: string;
  hint: string;
  level: 'info' | 'warning';
}

/** Station/soft-AP state of one board; `notify` raises PENDING_WIFI so the firmware polls the new state. */
export class Esp32Wifi {
  private connected: AccessPoint | null = null;
  softAp = '';
  ip = '';

  constructor(
    readonly mac: Uint8Array,
    private readonly accessPoints: AccessPoint[],
    private readonly notify: (bits: number) => void,
    private readonly warn: (warning: WifiWarning) => void,
  ) {}

  get connectedSsid(): string {
    return this.connected?.ssid ?? '';
  }

  /** Live signal level of the first access point (the one the examples use). */
  setSignal(rssi: number): void {
    const ap = this.accessPoints[0];
    if (!ap || ap.rssi === rssi) return;
    ap.rssi = rssi;
    if (this.connected === ap) this.notify(PENDING_WIFI);
  }

  handle(op: number, tx: Uint8Array): MailboxReply {
    switch (op) {
      case MBOX_OP_MAC:
        return { status: 0, rx: this.mac };
      case MBOX_OP_WIFI_CONNECT:
        return this.connect(tx);
      case MBOX_OP_WIFI_STATE: {
        const ap = this.connected;
        const inReach = !!ap && ap.rssi > RSSI_OUT_OF_RANGE;
        if (!inReach) this.connected = null;
        return { status: inReach ? 1 : 0, rx: ap ? this.signal(ap) : undefined };
      }
      case MBOX_OP_WIFI_DISCONNECT:
        this.connected = null;
        this.ip = '';
        return { status: 0 };
      case MBOX_OP_WIFI_SCAN:
        return { status: 0, rx: this.scan() };
      case MBOX_OP_WIFI_AP:
        this.softAp = cStrings(tx)[0] ?? '';
        return { status: 0 };
      case MBOX_OP_WIFI_IP:
        this.ip = tx.length >= 4 ? `${tx[0]}.${tx[1]}.${tx[2]}.${tx[3]}` : '';
        return { status: 0 };
      default:
        return { status: -1 };
    }
  }

  private connect(tx: Uint8Array): MailboxReply {
    const [ssid = '', password = ''] = cStrings(tx);
    this.connected = null;
    const ap = this.accessPoints.find((a) => a.ssid === ssid);
    const known = this.accessPoints.map((a) => `"${a.ssid}"`).join(', ');
    if (!ap) {
      this.warn({
        key: 'wifi-ssid',
        level: 'warning',
        message: t(
          `WiFi.begin("${ssid}"): bu adda bir ağ yok (WL_NO_SSID_AVAIL).`,
          `WiFi.begin("${ssid}"): no network with that name (WL_NO_SSID_AVAIL).`,
        ),
        hint: t(
          `Kartın "Sanal WiFi ağları" ayarındaki ağlar: ${known || 'yok'}. Sketch'teki SSID'yi bunlardan biri yap ya da ağı ayara ekle.`,
          `Networks in the board's "Virtual WiFi networks" setting: ${known || 'none'}. Set the sketch SSID to one of them or add the network to the setting.`,
        ),
      });
      return { status: WL_NO_SSID_AVAIL };
    }
    if (ap.rssi <= RSSI_MIN_CONNECT) {
      this.warn({
        key: 'wifi-range',
        level: 'warning',
        message: t(
          `"${ssid}" ağının sinyali çok zayıf (${ap.rssi} dBm); bağlantı kurulamadı.`,
          `Signal for network "${ssid}" is too weak (${ap.rssi} dBm); connection failed.`,
        ),
        hint: t(
          `Kartın "WiFi sinyal gücü" kaydırıcısını ${RSSI_MIN_CONNECT} dBm'in üstüne çek.`,
          `Move the board's "WiFi signal strength" slider above ${RSSI_MIN_CONNECT} dBm.`,
        ),
      });
      return { status: WL_NO_SSID_AVAIL };
    }
    if (ap.password !== password) {
      this.warn({
        key: 'wifi-password',
        level: 'warning',
        message: t(
          `"${ssid}" ağına bağlanılamadı: parola yanlış (WL_CONNECT_FAILED).`,
          `Failed to connect to "${ssid}": wrong password (WL_CONNECT_FAILED).`,
        ),
        hint: ap.password
          ? t(
              `Bu ağın parolası ayarda "${ap.password}" (${ap.password.length} karakter); sketch'teki parola ${password.length} karakter.`,
              `This network's configured password is "${ap.password}" (${ap.password.length} chars); the sketch password is ${password.length} chars.`,
            )
          : t(
              `"${ssid}" açık bir ağ: sketch'te WiFi.begin("${ssid}") ya da boş parola kullan.`,
              `"${ssid}" is an open network: use WiFi.begin("${ssid}") or an empty password in your sketch.`,
            ),
      });
      return { status: WL_CONNECT_FAILED };
    }
    if (ap.password && ap.password.length < 8) {
      this.warn({
        key: 'wifi-short-password',
        level: 'info',
        message: t(
          `"${ssid}" ağının parolası 8 karakterden kısa; gerçek WPA2 erişim noktası böyle bir parolayı kabul etmez.`,
          `The password for "${ssid}" is shorter than 8 characters; a real WPA2 access point will reject it.`,
        ),
        hint: t('Ayardaki parolayı en az 8 karakter yap.', 'Set the configured password to at least 8 characters.'),
      });
    }
    this.connected = ap;
    return { status: WL_CONNECTED, rx: this.signal(ap) };
  }

  private signal(ap: AccessPoint): Uint8Array {
    // A real reading wanders by a few dB from one query to the next.
    const rssi = Math.max(-127, Math.min(0, Math.round(ap.rssi + (Math.random() * 4 - 2))));
    return new Uint8Array([rssi & 0xff, ap.channel]);
  }

  private scan(): Uint8Array {
    const out: number[] = [];
    for (const ap of this.accessPoints) {
      if (ap.rssi <= RSSI_OUT_OF_RANGE) continue;
      const ssid = new TextEncoder().encode(ap.ssid).subarray(0, 32);
      const [rssi] = this.signal(ap);
      // auth: 0 = open, 3 = WPA2-PSK (wifi_auth_mode_t)
      out.push(rssi, ap.channel, ap.password ? 3 : 0, ssid.length, ...ssid);
    }
    return new Uint8Array(out);
  }
}

/** Splits NUL-terminated strings. */
function cStrings(bytes: Uint8Array): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] !== 0) continue;
    parts.push(new TextDecoder().decode(bytes.subarray(start, i)));
    start = i + 1;
  }
  if (start < bytes.length) parts.push(new TextDecoder().decode(bytes.subarray(start)));
  return parts;
}

/** Base MAC derived from the board id (stable across runs); the low two bits stay free for the AP/BT MACs. */
export function boardMac(id: string): Uint8Array {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  h >>>= 0;
  // 24:0A:C4 is an Espressif prefix; the last three bytes come from the id.
  return new Uint8Array([0x24, 0x0a, 0xc4, (h >> 16) & 0xff, (h >> 8) & 0xff, h & 0xfc]);
}
