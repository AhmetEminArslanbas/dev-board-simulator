import { describe, expect, it } from 'vitest';
import {
  Esp32Wifi,
  MBOX_OP_MAC,
  MBOX_OP_WIFI_CONNECT,
  MBOX_OP_WIFI_SCAN,
  MBOX_OP_WIFI_STATE,
  PENDING_WIFI,
  WL_CONNECTED,
  WL_CONNECT_FAILED,
  WL_NO_SSID_AVAIL,
  WifiWarning,
  boardMac,
  parseAccessPoints,
} from '../src/mailbox';

const request = (...parts: string[]) => new TextEncoder().encode(parts.map((p) => `${p}\0`).join(''));

function setup() {
  const notified: number[] = [];
  const warnings: WifiWarning[] = [];
  const wifi = new Esp32Wifi(boardMac('esp32'), parseAccessPoints('HomeWiFi:12345678;GuestNet:', -50), (b) => notified.push(b), (w) => warnings.push(w));
  return { wifi, notified, warnings };
}

describe('ESP32 WiFi mailbox', () => {
  it('reports a stable Espressif MAC with the low bits free', () => {
    const { wifi } = setup();
    const mac = wifi.handle(MBOX_OP_MAC, new Uint8Array()).rx!;
    expect([...mac.subarray(0, 3)]).toEqual([0x24, 0x0a, 0xc4]);
    expect(mac[5] & 3).toBe(0);
    expect([...boardMac('esp32')]).toEqual([...mac]);
  });

  it('connects with the right password and explains wrong credentials', () => {
    const { wifi, warnings } = setup();
    expect(wifi.handle(MBOX_OP_WIFI_CONNECT, request('Nope', 'x')).status).toBe(WL_NO_SSID_AVAIL);
    expect(warnings.at(-1)?.hint).toContain('"HomeWiFi"');
    expect(wifi.handle(MBOX_OP_WIFI_CONNECT, request('HomeWiFi', 'wrong')).status).toBe(WL_CONNECT_FAILED);
    expect(warnings.at(-1)?.key).toBe('wifi-password');
    const ok = wifi.handle(MBOX_OP_WIFI_CONNECT, request('HomeWiFi', '12345678'));
    expect(ok.status).toBe(WL_CONNECTED);
    expect((ok.rx![0] << 24) >> 24).toBeGreaterThanOrEqual(-52);
    expect(wifi.connectedSsid).toBe('HomeWiFi');
    // Open network: empty password
    expect(wifi.handle(MBOX_OP_WIFI_CONNECT, request('GuestNet', '')).status).toBe(WL_CONNECTED);
  });

  it('drops the station when the signal leaves the range and notifies the firmware', () => {
    const { wifi, notified } = setup();
    wifi.handle(MBOX_OP_WIFI_CONNECT, request('HomeWiFi', '12345678'));
    expect(wifi.handle(MBOX_OP_WIFI_STATE, new Uint8Array()).status).toBe(1);
    wifi.setSignal(-100);
    expect(notified).toEqual([PENDING_WIFI]);
    expect(wifi.handle(MBOX_OP_WIFI_STATE, new Uint8Array()).status).toBe(0);
    expect(wifi.handle(MBOX_OP_WIFI_CONNECT, request('HomeWiFi', '12345678')).status).toBe(WL_NO_SSID_AVAIL);
    wifi.setSignal(-60);
    expect(wifi.handle(MBOX_OP_WIFI_CONNECT, request('HomeWiFi', '12345678')).status).toBe(WL_CONNECTED);
  });

  it('lists the access points in reach', () => {
    const { wifi } = setup();
    const rx = wifi.handle(MBOX_OP_WIFI_SCAN, new Uint8Array()).rx!;
    const entries: { ssid: string; auth: number }[] = [];
    for (let i = 0; i < rx.length; ) {
      const len = rx[i + 3];
      entries.push({ auth: rx[i + 2], ssid: new TextDecoder().decode(rx.subarray(i + 4, i + 4 + len)) });
      i += 4 + len;
    }
    expect(entries).toEqual([
      { ssid: 'HomeWiFi', auth: 3 },
      { ssid: 'GuestNet', auth: 0 },
    ]);
  });
});
