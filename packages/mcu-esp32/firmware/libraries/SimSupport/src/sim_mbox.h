// Mailbox to the Arduino Simulasyon simulator (QEMU device, see esp_sim_bridge.c).
// Keep the operation codes in sync with packages/mcu-esp32/src/mailbox.ts.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum {
  SIM_OP_MAC = 0x01,             // rx: 6-byte base MAC of this board
  SIM_OP_WIFI_CONNECT = 0x10,    // tx: ssid\0pass\0; status: wl_status_t; rx: rssi(i8), channel(u8)
  SIM_OP_WIFI_STATE = 0x11,      // status: 1 = access point in reach; rx: rssi(i8), channel(u8)
  SIM_OP_WIFI_DISCONNECT = 0x12,
  SIM_OP_WIFI_SCAN = 0x13,       // rx: entries {rssi(i8), channel(u8), auth(u8), len(u8), ssid[len]}
  SIM_OP_WIFI_AP = 0x14,         // tx: ssid\0pass\0 (empty ssid: access point off)
  SIM_OP_WIFI_IP = 0x15,         // tx: ip(4): the address the station got
  SIM_OP_ESPNOW_INIT = 0x20,     // tx: enabled(u8), channel(u8); enabled = 0 on deinit
  SIM_OP_ESPNOW_SEND = 0x21,     // tx: dest mac(6), channel(u8), data; status 0 = queued, 1 = refused
  SIM_OP_ESPNOW_POLL = 0x22,     // status 1 = event in rx, 0 = none; rx: 1, src(6), dst(6), rssi(i8), len(u16 LE), data
                                 //                                    or 2, dst(6), result(u8: 0 = success, 1 = fail)
  SIM_OP_BT_INIT = 0x30,         // tx: enabled(u8), master(u8), name; status 0 = ok, 1 = refused (no Bluetooth Classic)
  SIM_OP_BT_SEND = 0x31,         // tx: data; status = bytes accepted (0 without a link)
  SIM_OP_BT_POLL = 0x32,         // status 1 = event in rx, 0 = none; rx: 1, role(u8: 0 slave, 1 master), peer addr(6)  (linked)
                                 //                                    or 2                                                (link lost)
                                 //                                    or 3, data
  SIM_OP_BT_CONNECT = 0x33,      // tx: kind(u8: 0 = name, 1 = address), name or addr(6); status 0 = trying, 1 = refused
  SIM_OP_BT_DISCONNECT = 0x34,   // drops the link and cancels a pending connect
  SIM_OP_BT_PIN = 0x35,          // tx: pin
  SIM_OP_BLE_INIT = 0x40,        // tx: enabled(u8), name; enabled = 0 on deinit
  SIM_OP_BLE_GATT_CLEAR = 0x41,  // forgets the GATT table (start of a full upload)
  SIM_OP_BLE_GATT_SERVICE = 0x42,  // tx: uuid(16, big endian); opens a service
  SIM_OP_BLE_GATT_CHAR = 0x43,   // tx: cid(u16 LE), uuid(16), props(u8), vlen(u16 LE), value, ndesc(u8), ndesc * {uuid(16), dlen(u8), data}
  SIM_OP_BLE_VALUE = 0x44,       // tx: cid(u16 LE), data; the characteristic value changed (setValue)
  SIM_OP_BLE_NOTIFY = 0x45,      // tx: cid(u16 LE), indicate(u8); status 0 = sent, 1 = nobody listens
  SIM_OP_BLE_POLL = 0x46,        // status 1 = event in rx, 0 = none; rx: 1, addr(6), mtu(u16 LE)  (connected)
                                 //                                    or 2, reason(u8)             (disconnected)
                                 //                                    or 3, cid(u16 LE), data      (written)
                                 //                                    or 4, cid(u16 LE), flags(u8: 1 notify, 2 indicate)
                                 //                                    or 5, cid(u16 LE)            (read)
  SIM_OP_BLE_ADV = 0x47,         // tx: start(u8), n(u8), n * uuid(16); start = 0 stops advertising
  SIM_OP_BLE_DISCONNECT = 0x48,  // the server drops the link
  SIM_OP_BLE_MTU = 0x49,         // tx: mtu(u16 LE), the local MTU used in the next MTU exchange
};

// Bits of the PENDING register (raised by the simulator)
#define SIM_PENDING_WIFI   (1u << 0)
#define SIM_PENDING_ESPNOW (1u << 1)
#define SIM_PENDING_BT     (1u << 2)
#define SIM_PENDING_BLE    (1u << 3)

#define SIM_MBOX_NO_SIM INT32_MIN

// True when the firmware runs in the simulator with its bridge connected.
bool sim_mbox_present(void);
// Sends one request and waits for the answer (virtual time stands still meanwhile).
// Returns the status, or SIM_MBOX_NO_SIM without a simulator.
int32_t sim_mbox_call(uint8_t op, const void *tx, size_t tx_len, void *rx, size_t rx_cap, size_t *rx_len);
// Returns and clears the PENDING bits in `mask`.
uint32_t sim_mbox_take_pending(uint32_t mask);

#ifdef __cplusplus
}
#endif
