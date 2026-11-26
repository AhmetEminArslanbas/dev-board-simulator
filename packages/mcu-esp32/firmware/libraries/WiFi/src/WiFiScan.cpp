// Simulated scan: the simulator answers instantly, results are kept as wifi_ap_record_t like the original.
#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

#include <stdlib.h>
#include <string.h>

#include "Network.h"
#include "WiFiSim.h"
#include "sim_mbox.h"

bool WiFiScanClass::_scanAsync = false;
uint32_t WiFiScanClass::_scanStarted = 0;
uint32_t WiFiScanClass::_scanTimeout = 60000;
uint16_t WiFiScanClass::_scanCount = 0;
uint32_t WiFiScanClass::_scanActiveMinTime = 100;
void *WiFiScanClass::_scanResult = nullptr;

void WiFiScanClass::setScanTimeout(uint32_t ms) {
  _scanTimeout = ms;
}

void WiFiScanClass::setScanActiveMinTime(uint32_t ms) {
  _scanActiveMinTime = ms;
}

int16_t WiFiScanClass::scanNetworks(
  bool async, bool show_hidden, bool, uint32_t, uint8_t channel, const char *ssid, const uint8_t *
) {
  wifisim::init();
  _scanAsync = async;
  WiFi.enableSTA(true);
  scanDelete();

  static uint8_t rx[1024];
  size_t rxLen = 0;
  int32_t st = sim_mbox_call(SIM_OP_WIFI_SCAN, nullptr, 0, rx, sizeof(rx), &rxLen);
  if (st == SIM_MBOX_NO_SIM) rxLen = 0;

  uint16_t cap = 0;
  for (size_t p = 0; p + 4 <= rxLen; p += 4 + rx[p + 3]) cap++;
  if (cap) _scanResult = calloc(cap, sizeof(wifi_ap_record_t));
  if (cap && !_scanResult) return WIFI_SCAN_FAILED;

  auto *records = (wifi_ap_record_t *)_scanResult;
  for (size_t p = 0; p + 4 <= rxLen && p + 4 + rx[p + 3] <= rxLen; p += 4 + rx[p + 3]) {
    uint8_t len = rx[p + 3];
    char name[33] = {0};
    memcpy(name, rx + p + 4, len > 32 ? 32 : len);
    if ((!len && !show_hidden) || (channel && channel != rx[p + 1]) || (ssid && strcmp(ssid, name))) continue;
    wifi_ap_record_t &r = records[_scanCount++];
    strlcpy((char *)r.ssid, name, sizeof(r.ssid));
    wifisim::fakeBssid(name, r.bssid);
    r.rssi = (int8_t)rx[p];
    r.primary = rx[p + 1];
    r.authmode = (wifi_auth_mode_t)rx[p + 2];
    r.pairwise_cipher = r.authmode == WIFI_AUTH_OPEN ? WIFI_CIPHER_TYPE_NONE : WIFI_CIPHER_TYPE_CCMP;
    r.group_cipher = r.pairwise_cipher;
  }

  _scanStarted = millis();
  WiFiGenericClass::setStatusBits(WIFI_SCAN_DONE_BIT);
  WiFiGenericClass::clearStatusBits(WIFI_SCANNING_BIT);
  wifisim::post(ARDUINO_EVENT_WIFI_SCAN_DONE);
  return _scanAsync ? WIFI_SCAN_RUNNING : (int16_t)_scanCount;
}

void WiFiScanClass::_scanDone() {}

void *WiFiScanClass::_getScanInfoByIndex(int i) {
  if (!_scanResult || (size_t)i >= _scanCount) return 0;
  return reinterpret_cast<wifi_ap_record_t *>(_scanResult) + i;
}

int16_t WiFiScanClass::scanComplete() {
  if (WiFiGenericClass::getStatusBits() & WIFI_SCAN_DONE_BIT) return _scanCount;
  return WIFI_SCAN_FAILED;
}

void WiFiScanClass::scanDelete() {
  WiFiGenericClass::clearStatusBits(WIFI_SCAN_DONE_BIT);
  WiFiGenericClass::clearStatusBits(WIFI_SCANNING_BIT);
  if (_scanResult) {
    free(_scanResult);
    _scanResult = NULL;
  }
  _scanCount = 0;
}

bool WiFiScanClass::getNetworkInfo(uint8_t i, String &ssid, uint8_t &encType, int32_t &rssi, uint8_t *&bssid, int32_t &channel) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  if (!it) return false;
  ssid = (const char *)it->ssid;
  encType = it->authmode;
  rssi = it->rssi;
  bssid = it->bssid;
  channel = it->primary;
  return true;
}

String WiFiScanClass::SSID(uint8_t i) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  return it ? String(reinterpret_cast<const char *>(it->ssid)) : String();
}

wifi_auth_mode_t WiFiScanClass::encryptionType(uint8_t i) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  return it ? it->authmode : WIFI_AUTH_OPEN;
}

int32_t WiFiScanClass::RSSI(uint8_t i) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  return it ? it->rssi : 0;
}

uint8_t *WiFiScanClass::BSSID(uint8_t i, uint8_t *buff) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  if (buff != NULL) {
    if (!it) {
      memset(buff, 0, 6);
    } else {
      memcpy(buff, it->bssid, 6);
    }
    return buff;
  }
  return it ? it->bssid : 0;
}

String WiFiScanClass::BSSIDstr(uint8_t i) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  if (!it) return String();
  char mac[18];
  snprintf(mac, sizeof(mac), "%02X:%02X:%02X:%02X:%02X:%02X", it->bssid[0], it->bssid[1], it->bssid[2], it->bssid[3], it->bssid[4], it->bssid[5]);
  return String(mac);
}

int32_t WiFiScanClass::channel(uint8_t i) {
  wifi_ap_record_t *it = reinterpret_cast<wifi_ap_record_t *>(_getScanInfoByIndex(i));
  return it ? it->primary : 0;
}

#endif /* SOC_WIFI_SUPPORTED */
