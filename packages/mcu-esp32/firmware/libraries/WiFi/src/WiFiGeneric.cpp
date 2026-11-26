#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

#include <string.h>

#include "Network.h"
#include "WiFiSim.h"
#include "sim_mbox.h"
#include "sim_net.h"

namespace wifisim {

static SemaphoreHandle_t s_mutex;
static bool s_inited;

static SemaphoreHandle_t mutex() {
  if (!s_mutex) s_mutex = xSemaphoreCreateRecursiveMutex();
  return s_mutex;
}

Lock::Lock() {
  xSemaphoreTakeRecursive(mutex(), portMAX_DELAY);
}

Lock::~Lock() {
  xSemaphoreGiveRecursive(s_mutex);
}

void init() {
  Lock lock;
  if (s_inited) return;
  s_inited = true;
  Network.begin();
  post(ARDUINO_EVENT_WIFI_READY);
}

bool present() {
  return sim_mbox_present();
}

void post(arduino_event_id_t id, const arduino_event_info_t *info) {
  arduino_event_t event;
  memset(&event, 0, sizeof(event));
  event.event_id = id;
  if (info) event.event_info = *info;
  Network.postEvent(&event);
}

void fakeBssid(const char *ssid, uint8_t out[6]) {
  uint32_t h = 2166136261u;
  for (const char *p = ssid; *p; ++p) h = (h ^ (uint8_t)*p) * 16777619u;
  out[0] = 0x02;  // locally administered, unicast
  out[1] = 0x1A;
  out[2] = h >> 24;
  out[3] = h >> 16;
  out[4] = h >> 8;
  out[5] = h;
}

void baseMac(uint8_t mac[6]) {
  sim_net_mac(mac);
}

}  // namespace wifisim

bool WiFiGenericClass::_persistent = true;
bool WiFiGenericClass::_long_range = false;
wifi_ps_type_t WiFiGenericClass::_sleepEnabled = WIFI_PS_MIN_MODEM;
bool WiFiGenericClass::_wifiUseStaticBuffers = false;

static wifi_mode_t s_mode = WIFI_MODE_NULL;
static wifi_power_t s_txPower = WIFI_POWER_19_5dBm;

WiFiGenericClass::WiFiGenericClass() {}

const char *WiFiGenericClass::disconnectReasonName(wifi_err_reason_t reason) {
  return WiFi.STA.disconnectReasonName(reason);
}

const char *WiFiGenericClass::eventName(arduino_event_id_t id) {
  return Network.eventName(id);
}

const char *WiFiGenericClass::getHostname() {
  return NetworkManager::getHostname();
}

bool WiFiGenericClass::setHostname(const char *hostname) {
  if (!hostname || !*hostname || strlen(hostname) > 31) return false;
  NetworkManager::setHostname(hostname);
  if (sim_net_netif()) esp_netif_set_hostname(sim_net_netif(), hostname);
  return true;
}

void WiFiGenericClass::_eventCallback(arduino_event_t *) {}

int32_t WiFiGenericClass::channel(void) {
  return wifisim::radioChannel();
}

int WiFiGenericClass::setChannel(uint8_t primary, wifi_second_chan_t) {
  if (primary < 1 || primary > 13) return ESP_ERR_INVALID_ARG;
  wifisim::setManualChannel(primary);
  return ESP_OK;
}

void WiFiGenericClass::persistent(bool persistent) {
  _persistent = persistent;
}

void WiFiGenericClass::enableLongRange(bool enable) {
  _long_range = enable;
}

bool WiFiGenericClass::mode(wifi_mode_t m) {
  wifisim::init();
  wifisim::Lock lock;
  wifi_mode_t old = s_mode;
  if (old == m) return true;
  s_mode = m;
  bool staOld = old & WIFI_MODE_STA, staNew = m & WIFI_MODE_STA;
  bool apOld = old & WIFI_MODE_AP, apNew = m & WIFI_MODE_AP;
  if (!staOld && staNew) WiFi.STA.onEnable();
  if (staOld && !staNew) WiFi.STA.onDisable();
  if (!apOld && apNew) WiFi.AP.onEnable();
  if (apOld && !apNew) WiFi.AP.onDisable();
  return true;
}

wifi_mode_t WiFiGenericClass::getMode() {
  return s_mode;
}

bool WiFiGenericClass::enableSTA(bool enable) {
  wifi_mode_t m = getMode();
  if (((m & WIFI_MODE_STA) != 0) == enable) return true;
  return mode((wifi_mode_t)(enable ? (m | WIFI_MODE_STA) : (m & ~WIFI_MODE_STA)));
}

bool WiFiGenericClass::enableAP(bool enable) {
  wifi_mode_t m = getMode();
  if (((m & WIFI_MODE_AP) != 0) == enable) return true;
  return mode((wifi_mode_t)(enable ? (m | WIFI_MODE_AP) : (m & ~WIFI_MODE_AP)));
}

bool WiFiGenericClass::setSleep(bool enabled) {
  return setSleep(enabled ? WIFI_PS_MIN_MODEM : WIFI_PS_NONE);
}

bool WiFiGenericClass::setSleep(wifi_ps_type_t sleepType) {
  _sleepEnabled = sleepType;
  return true;
}

wifi_ps_type_t WiFiGenericClass::getSleep() {
  return _sleepEnabled;
}

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 4, 2)
bool WiFiGenericClass::setBandMode(wifi_band_mode_t band_mode) {
  return band_mode == WIFI_BAND_MODE_2G_ONLY || band_mode == WIFI_BAND_MODE_AUTO;
}

wifi_band_mode_t WiFiGenericClass::getBandMode() {
  return WIFI_BAND_MODE_2G_ONLY;
}
#endif

wifi_band_t WiFiGenericClass::getBand() {
  return WIFI_BAND_2G;
}

bool WiFiGenericClass::setTxPower(wifi_power_t power) {
  s_txPower = power;
  return true;
}

wifi_power_t WiFiGenericClass::getTxPower() {
  return s_txPower;
}

bool WiFiGenericClass::initiateFTM(uint8_t, uint16_t, uint8_t, const uint8_t *) {
  return false;
}

bool WiFiGenericClass::setDualAntennaConfig(uint8_t, uint8_t, wifi_rx_ant_t, wifi_tx_ant_t) {
  return true;
}

bool WiFiGenericClass::useStaticBuffers() {
  return _wifiUseStaticBuffers;
}

void WiFiGenericClass::useStaticBuffers(bool bufferMode) {
  _wifiUseStaticBuffers = bufferMode;
}

int WiFiGenericClass::hostByName(const char *aHostname, IPAddress &aResult) {
  return Network.hostByName(aHostname, aResult);
}

IPAddress WiFiGenericClass::calculateNetworkID(IPAddress ip, IPAddress subnet) {
  IPAddress networkID;
  for (size_t i = 0; i < 4; i++) networkID[i] = subnet[i] & ip[i];
  return networkID;
}

IPAddress WiFiGenericClass::calculateBroadcast(IPAddress ip, IPAddress subnet) {
  IPAddress broadcastIp;
  for (int i = 0; i < 4; i++) broadcastIp[i] = ~subnet[i] | ip[i];
  return broadcastIp;
}

uint8_t WiFiGenericClass::calculateSubnetCIDR(IPAddress subnetMask) {
  uint8_t cidr = 0;
  for (uint8_t i = 0; i < 4; i++) {
    for (uint8_t bit = 0x80; bit && (subnetMask[i] & bit); bit >>= 1) cidr++;
  }
  return cidr;
}

wifi_event_id_t WiFiGenericClass::onEvent(WiFiEventCb cbEvent, arduino_event_id_t event) {
  return Network.onEvent(cbEvent, event);
}

wifi_event_id_t WiFiGenericClass::onEvent(WiFiEventFuncCb cbEvent, arduino_event_id_t event) {
  return Network.onEvent(cbEvent, event);
}

wifi_event_id_t WiFiGenericClass::onEvent(WiFiEventSysCb cbEvent, arduino_event_id_t event) {
  return Network.onEvent(cbEvent, event);
}

void WiFiGenericClass::removeEvent(WiFiEventCb cbEvent, arduino_event_id_t event) {
  Network.removeEvent(cbEvent, event);
}

void WiFiGenericClass::removeEvent(WiFiEventSysCb cbEvent, arduino_event_id_t event) {
  Network.removeEvent(cbEvent, event);
}

void WiFiGenericClass::removeEvent(wifi_event_id_t id) {
  Network.removeEvent(id);
}

int WiFiGenericClass::setStatusBits(int bits) {
  return Network.setStatusBits(bits);
}

int WiFiGenericClass::clearStatusBits(int bits) {
  return Network.clearStatusBits(bits);
}

int WiFiGenericClass::getStatusBits() {
  return Network.getStatusBits();
}

int WiFiGenericClass::waitStatusBits(int bits, uint32_t timeout_ms) {
  return Network.waitStatusBits(bits, timeout_ms);
}

#endif /* SOC_WIFI_SUPPORTED */
