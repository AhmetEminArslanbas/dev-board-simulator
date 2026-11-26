// Simulated soft access point: only announced to the simulator, no stations ever join.
#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

#include <string.h>

#include "WiFiSim.h"
#include "sim_mbox.h"

namespace {

struct ApState {
  char ssid[33];
  char pass[65];
  char hostname[32];
  IPAddress ip = IPAddress(192, 168, 4, 1);
  IPAddress mask = IPAddress(255, 255, 255, 0);
};

ApState ap;

void announce(const char *ssid, const char *pass) {
  uint8_t tx[sizeof(ap.ssid) + sizeof(ap.pass)];
  size_t ssidLen = strlen(ssid) + 1, passLen = strlen(pass) + 1;
  memcpy(tx, ssid, ssidLen);
  memcpy(tx + ssidLen, pass, passLen);
  sim_mbox_call(SIM_OP_WIFI_AP, tx, ssidLen + passLen, nullptr, 0, nullptr);
}

}  // namespace

APClass::APClass() : _wifi_ap_event_handle(0) {}

APClass::~APClass() {}

size_t APClass::printDriverInfo(Print &out) const {
  return out.print("WiFi AP (simulated)");
}

void APClass::_onApEvent(int32_t, void *) {}

bool APClass::onEnable() {
  wifisim::post(ARDUINO_EVENT_WIFI_AP_START);
  return true;
}

bool APClass::onDisable() {
  clear();
  wifisim::post(ARDUINO_EVENT_WIFI_AP_STOP);
  return true;
}

bool APClass::begin() {
  return WiFi.enableAP(true);
}

bool APClass::end() {
  return WiFi.enableAP(false);
}

bool APClass::create(const char *ssid, const char *passphrase, int, int, int, bool, wifi_auth_mode_t, wifi_cipher_type_t) {
  if (!ssid || !*ssid || strlen(ssid) > 32) return false;
  if (passphrase && *passphrase && (strlen(passphrase) < 8 || strlen(passphrase) > 64)) return false;
  if (!begin()) return false;
  wifisim::Lock lock;
  strlcpy(ap.ssid, ssid, sizeof(ap.ssid));
  strlcpy(ap.pass, passphrase ? passphrase : "", sizeof(ap.pass));
  announce(ap.ssid, ap.pass);
  return true;
}

bool APClass::clear() {
  wifisim::Lock lock;
  if (ap.ssid[0]) announce("", "");
  ap.ssid[0] = 0;
  ap.pass[0] = 0;
  return true;
}

bool APClass::bandwidth(wifi_bandwidth_t) {
  return true;
}

bool APClass::enableNAPT(bool) {
  return true;
}

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 4, 2)
bool APClass::enableDhcpCaptivePortal() {
  return true;
}
#endif

String APClass::SSID(void) const {
  return String(ap.ssid);
}

uint8_t APClass::stationCount() {
  return 0;
}

bool WiFiAPClass::softAP(
  const char *ssid, const char *passphrase, int channel, int ssid_hidden, int max_connection, bool ftm_responder, wifi_auth_mode_t auth_mode,
  wifi_cipher_type_t cipher
) {
  return AP.create(ssid, passphrase, channel, ssid_hidden, max_connection, ftm_responder, auth_mode, cipher);
}

bool WiFiAPClass::softAPConfig(IPAddress local_ip, IPAddress, IPAddress subnet, IPAddress, IPAddress) {
  wifisim::Lock lock;
  ap.ip = local_ip;
  ap.mask = subnet;
  return true;
}

bool WiFiAPClass::softAPdisconnect(bool wifioff) {
  AP.clear();
  return wifioff ? AP.end() : true;
}

bool WiFiAPClass::softAPbandwidth(wifi_bandwidth_t bandwidth) {
  return AP.bandwidth(bandwidth);
}

uint8_t WiFiAPClass::softAPgetStationNum() {
  return AP.stationCount();
}

String WiFiAPClass::softAPSSID(void) const {
  return AP.SSID();
}

IPAddress WiFiAPClass::softAPIP() {
  return ap.ip;
}

IPAddress WiFiAPClass::softAPBroadcastIP() {
  return WiFiGenericClass::calculateBroadcast(ap.ip, ap.mask);
}

IPAddress WiFiAPClass::softAPNetworkID() {
  return WiFiGenericClass::calculateNetworkID(ap.ip, ap.mask);
}

IPAddress WiFiAPClass::softAPSubnetMask() {
  return ap.mask;
}

uint8_t WiFiAPClass::softAPSubnetCIDR() {
  return WiFiGenericClass::calculateSubnetCIDR(ap.mask);
}

#if CONFIG_LWIP_IPV6
bool WiFiAPClass::softAPenableIPv6(bool) {
  return false;
}

IPAddress WiFiAPClass::softAPlinkLocalIPv6() {
  return IPAddress(IPv6);
}
#endif

const char *WiFiAPClass::softAPgetHostname() {
  return ap.hostname[0] ? ap.hostname : WiFiGenericClass::getHostname();
}

bool WiFiAPClass::softAPsetHostname(const char *hostname) {
  if (!hostname || strlen(hostname) >= sizeof(ap.hostname)) return false;
  strlcpy(ap.hostname, hostname, sizeof(ap.hostname));
  return true;
}

uint8_t *WiFiAPClass::softAPmacAddress(uint8_t *mac) {
  if (!mac) return nullptr;
  wifisim::baseMac(mac);
  mac[5] += 1;
  return mac;
}

String WiFiAPClass::softAPmacAddress(void) {
  uint8_t m[6];
  softAPmacAddress(m);
  char str[18];
  snprintf(str, sizeof(str), "%02X:%02X:%02X:%02X:%02X:%02X", m[0], m[1], m[2], m[3], m[4], m[5]);
  return String(str);
}

#endif /* SOC_WIFI_SUPPORTED */
