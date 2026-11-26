// IDF Bluetooth types: the real headers on chips with Bluedroid (classic ESP32), a small stand-in elsewhere
// (ESP32-C3 has no Bluetooth Classic; BluetoothSerial compiles there but begin() fails).
#pragma once

#include "sdkconfig.h"

#if defined(CONFIG_BLUEDROID_ENABLED)

#include <esp_gap_bt_api.h>
#include <esp_spp_api.h>

#else

#include <stdbool.h>
#include <stdint.h>

#define ESP_BD_ADDR_LEN 6
typedef uint8_t esp_bd_addr_t[ESP_BD_ADDR_LEN];

typedef uint16_t esp_spp_sec_t;
#define ESP_SPP_SEC_NONE         0x0000
#define ESP_SPP_SEC_AUTHENTICATE 0x0012
#define ESP_SPP_SEC_ENCRYPT      0x0024

typedef enum { ESP_SPP_ROLE_MASTER = 0, ESP_SPP_ROLE_SLAVE = 1 } esp_spp_role_t;
typedef enum { ESP_SPP_SUCCESS = 0, ESP_SPP_FAILURE } esp_spp_status_t;
typedef enum {
  ESP_SPP_INIT_EVT = 0,
  ESP_SPP_OPEN_EVT = 26,
  ESP_SPP_CLOSE_EVT = 27,
  ESP_SPP_DATA_IND_EVT = 30,
  ESP_SPP_SRV_OPEN_EVT = 34,
} esp_spp_cb_event_t;

typedef union {
  struct {
    esp_spp_status_t status;
    uint32_t handle;
    int fd;
    esp_bd_addr_t rem_bda;
  } open;
  struct {
    esp_spp_status_t status;
    uint32_t handle;
    uint32_t new_listen_handle;
    int fd;
    esp_bd_addr_t rem_bda;
  } srv_open;
  struct {
    esp_spp_status_t status;
    uint32_t port_status;
    uint32_t handle;
    bool async;
  } close;
  struct {
    esp_spp_status_t status;
    uint32_t handle;
    uint16_t len;
    uint8_t *data;
  } data_ind;
} esp_spp_cb_param_t;

typedef void (*esp_spp_cb_t)(esp_spp_cb_event_t event, esp_spp_cb_param_t *param);

#endif
