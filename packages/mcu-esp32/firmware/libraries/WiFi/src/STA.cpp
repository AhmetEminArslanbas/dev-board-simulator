// Simulated station: the radio is the simulator mailbox, the link is SimSupport's virtual Ethernet.
#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

#include <string.h>

#include "Network.h"
#include "WiFiSim.h"
#include "esp_netif.h"
#include "sim_mbox.h"
#include "sim_net.h"

namespace {

constexpr uint32_t kPollMs = 100;
constexpr uint32_t kAssocMs = 300;         // association time of a successful connect
constexpr uint32_t kFailMs = 800;          // time until a failed connect is reported
constexpr uint32_t kRetryMs = 5000;        // auto-reconnect interval when the AP was not found
constexpr uint32_t kLostRetryMs = 2000;    // auto-reconnect interval after losing the AP

enum class Phase : uint8_t { Idle, Assoc, WaitIp, Up, Failed };

struct StaState {
  char ssid[33];
  char pass[65];
  int8_t rssi;
  uint8_t channel = 1;
  Phase phase = Phase::Idle;
  uint32_t dueMs;
  int32_t result;  // mailbox answer of the connect in flight
  bool retry;
  bool wantConnected;
  bool hasStatic;
  IPAddress ip, gateway, mask, dns1, dns2;
  TaskHandle_t task;
  uint16_t inactiveTime = 6;
};

StaState s;

bool due() {
  return (int32_t)(millis() - s.dueMs) >= 0;
}

void postStaInfo(arduino_event_id_t id, uint8_t reason) {
  arduino_event_info_t info;
  memset(&info, 0, sizeof(info));
  size_t len = strlen(s.ssid);
  if (id == ARDUINO_EVENT_WIFI_STA_CONNECTED) {
    auto &c = info.wifi_sta_connected;
    memcpy(c.ssid, s.ssid, len);
    c.ssid_len = len;
    wifisim::fakeBssid(s.ssid, c.bssid);
    c.channel = s.channel;
    c.authmode = s.pass[0] ? WIFI_AUTH_WPA2_PSK : WIFI_AUTH_OPEN;
  } else {
    auto &d = info.wifi_sta_disconnected;
    memcpy(d.ssid, s.ssid, len);
    d.ssid_len = len;
    wifisim::fakeBssid(s.ssid, d.bssid);
    d.reason = reason;
    d.rssi = s.rssi;
  }
  wifisim::post(id, &info);
}

void fillIpInfo(esp_netif_ip_info_t &out) {
  memset(&out, 0, sizeof(out));
  if (s.hasStatic) {
    out.ip.addr = (uint32_t)s.ip;
    out.gw.addr = (uint32_t)s.gateway;
    out.netmask.addr = (uint32_t)s.mask;
  } else if (sim_net_netif() && WiFi.STA.status() == WL_CONNECTED) {
    esp_netif_get_ip_info(sim_net_netif(), &out);
  }
}

void postGotIp() {
  arduino_event_info_t info;
  memset(&info, 0, sizeof(info));
  info.got_ip.esp_netif = sim_net_netif();
  info.got_ip.ip_changed = true;
  fillIpInfo(info.got_ip.ip_info);
  wifisim::post(ARDUINO_EVENT_WIFI_STA_GOT_IP, &info);
}

// Reports the link as gone; the caller holds the lock.
void dropLink() {
  bool associated = s.phase == Phase::WaitIp || s.phase == Phase::Up;
  bool hadIp = s.phase == Phase::Up;
  if (s.phase != Phase::Idle && wifisim::present()) {
    sim_mbox_call(SIM_OP_WIFI_DISCONNECT, nullptr, 0, nullptr, 0, nullptr);
  }
  sim_net_down();
  s.phase = Phase::Idle;
  s.retry = false;
  if (associated) postStaInfo(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, WIFI_REASON_ASSOC_LEAVE);
  if (hadIp) wifisim::post(ARDUINO_EVENT_WIFI_STA_LOST_IP);
}

void beginAttempt() {
  if (!wifisim::present()) {
    s.phase = Phase::Idle;
    WiFi.STA._setStatus(WL_DISCONNECTED);
    return;
  }
  uint8_t tx[sizeof(s.ssid) + sizeof(s.pass)];
  size_t ssidLen = strlen(s.ssid) + 1, passLen = strlen(s.pass) + 1;
  memcpy(tx, s.ssid, ssidLen);
  memcpy(tx + ssidLen, s.pass, passLen);
  uint8_t rx[2] = {0, 0};
  size_t rxLen = 0;
  s.result = sim_mbox_call(SIM_OP_WIFI_CONNECT, tx, ssidLen + passLen, rx, sizeof(rx), &rxLen);
  bool ok = s.result == WL_CONNECTED;
  if (ok && rxLen >= 2) {
    s.rssi = (int8_t)rx[0];
    s.channel = rx[1];
  }
  s.phase = Phase::Assoc;
  s.retry = false;
  s.dueMs = millis() + (ok ? kAssocMs : kFailMs);
  if (ok) {
    sim_net_up();  // DHCP runs while the association "takes place"
    if (sim_net_netif()) esp_netif_set_hostname(sim_net_netif(), WiFi.getHostname());
  }
}

void finishAssoc() {
  if (s.result == WL_CONNECTED) {
    postStaInfo(ARDUINO_EVENT_WIFI_STA_CONNECTED, 0);
    s.phase = Phase::WaitIp;
    return;
  }
  uint8_t reason = WIFI_REASON_UNSPECIFIED;
  wl_status_t status = WL_DISCONNECTED;
  if (s.result == WL_NO_SSID_AVAIL) {
    reason = WIFI_REASON_NO_AP_FOUND;
    status = WL_NO_SSID_AVAIL;
  } else if (s.result == WL_CONNECT_FAILED) {
    reason = WIFI_REASON_AUTH_FAIL;
    status = WL_CONNECT_FAILED;
  }
  WiFi.STA._setStatus(status);
  postStaInfo(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, reason);
  s.phase = Phase::Failed;
  s.retry = reason == WIFI_REASON_NO_AP_FOUND && WiFi.STA.getAutoReconnect();
  s.dueMs = millis() + kRetryMs;
}

void loseLink() {
  bool hadIp = s.phase == Phase::Up;
  sim_net_down();
  WiFi.STA._setStatus(WL_CONNECTION_LOST);
  postStaInfo(ARDUINO_EVENT_WIFI_STA_DISCONNECTED, WIFI_REASON_BEACON_TIMEOUT);
  if (hadIp) wifisim::post(ARDUINO_EVENT_WIFI_STA_LOST_IP);
  s.phase = Phase::Failed;
  s.retry = s.wantConnected && WiFi.STA.getAutoReconnect();
  s.dueMs = millis() + kLostRetryMs;
}

// Asks the simulator about the access point; returns false when it is out of reach.
bool queryState() {
  uint8_t rx[2] = {0, 0};
  size_t rxLen = 0;
  int32_t st = sim_mbox_call(SIM_OP_WIFI_STATE, nullptr, 0, rx, sizeof(rx), &rxLen);
  if (st == SIM_MBOX_NO_SIM) return true;
  if (st == 0) return false;
  if (rxLen >= 2) {
    s.rssi = (int8_t)rx[0];
    s.channel = rx[1];
  }
  return true;
}

void tick() {
  wifisim::Lock lock;
  bool pending = sim_mbox_take_pending(SIM_PENDING_WIFI) & SIM_PENDING_WIFI;
  bool linked = s.phase == Phase::WaitIp || s.phase == Phase::Up;
  if (pending && linked && !queryState()) {
    loseLink();
    return;
  }
  switch (s.phase) {
    case Phase::Assoc:
      if (due()) finishAssoc();
      break;
    case Phase::WaitIp:
      if (sim_net_has_ip()) {
        WiFi.STA._setStatus(WL_CONNECTED);
        postGotIp();
        s.phase = Phase::Up;
      }
      break;
    case Phase::Failed:
      if (s.retry && due()) beginAttempt();
      break;
    default:
      break;
  }
}

void monitorTask(void *) {
  for (;;) {
    ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(kPollMs));
    tick();
  }
}

void onIp(bool, const ip_event_got_ip_t *) {
  if (s.task) xTaskNotifyGive(s.task);
}

}  // namespace

namespace wifisim {

int32_t staChannel() {
  return s.channel;
}

static uint8_t s_manualChannel = 1;

int32_t radioChannel() {
  return WiFi.STA.status() == WL_CONNECTED ? s.channel : s_manualChannel;
}

void setManualChannel(uint8_t channel) {
  s_manualChannel = channel;
}

}  // namespace wifisim

STAClass::STAClass()
  : _minSecurity(WIFI_AUTH_WPA2_PSK), _scanMethod(WIFI_FAST_SCAN), _sortMethod(WIFI_CONNECT_AP_BY_SIGNAL), _autoReconnect(true), _status(WL_STOPPED),
    _wifi_sta_event_handle(0) {}

STAClass::~STAClass() {}

size_t STAClass::printDriverInfo(Print &out) const {
  return out.print("WiFi STA (simulated)");
}

void STAClass::_onStaEvent(int32_t, void *) {}

wl_status_t STAClass::status() {
  return _status;
}

void STAClass::_setStatus(wl_status_t status) {
  _status = status;
}

bool STAClass::onEnable() {
  wifisim::Lock lock;
  if (!s.task) xTaskCreate(monitorTask, "wifi_sim", 4096, nullptr, 1, &s.task);
  sim_net_on_ip(onIp);
  _status = WL_DISCONNECTED;
  setStatusBits(ESP_NETIF_STARTED_BIT);
  wifisim::post(ARDUINO_EVENT_WIFI_STA_START);
  return true;
}

bool STAClass::onDisable() {
  wifisim::Lock lock;
  s.wantConnected = false;
  dropLink();
  _status = WL_STOPPED;
  clearStatusBits(ESP_NETIF_STARTED_BIT);
  wifisim::post(ARDUINO_EVENT_WIFI_STA_STOP);
  return true;
}

bool STAClass::begin(bool tryConnect) {
  if (!WiFi.enableSTA(true)) return false;
  return tryConnect ? connect() : true;
}

bool STAClass::end() {
  return WiFi.enableSTA(false);
}

bool STAClass::bandwidth(wifi_bandwidth_t) {
  return true;
}

bool STAClass::connect() {
  if (!begin()) return false;
  wifisim::Lock lock;
  if (!s.ssid[0]) return false;
  dropLink();
  s.wantConnected = true;
  beginAttempt();
  if (s.task) xTaskNotifyGive(s.task);
  return true;
}

bool STAClass::connect(const char *ssid, const char *passphrase, int32_t, const uint8_t *, bool tryConnect) {
  if (!ssid || !*ssid || strlen(ssid) > 32) return false;
  if (passphrase && strlen(passphrase) > 64) return false;
  if (!begin()) return false;
  wifisim::Lock lock;
  const char *pass = passphrase ? passphrase : "";
  bool active = s.phase == Phase::Assoc || s.phase == Phase::WaitIp || s.phase == Phase::Up;
  if (active && !strcmp(s.ssid, ssid) && !strcmp(s.pass, pass)) return true;
  strlcpy(s.ssid, ssid, sizeof(s.ssid));
  strlcpy(s.pass, pass, sizeof(s.pass));
  return tryConnect ? connect() : true;
}

bool STAClass::disconnect(bool eraseap, unsigned long) {
  wifisim::Lock lock;
  s.wantConnected = false;
  dropLink();
  if (eraseap) erase();
  if ((WiFiGenericClass::getMode() & WIFI_MODE_STA) && _status != WL_STOPPED) _status = WL_DISCONNECTED;
  return true;
}

bool STAClass::reconnect() {
  if ((WiFiGenericClass::getMode() & WIFI_MODE_STA) == 0) return false;
  return connect();
}

bool STAClass::erase() {
  wifisim::Lock lock;
  s.ssid[0] = 0;
  s.pass[0] = 0;
  return true;
}

uint8_t STAClass::waitForConnectResult(unsigned long timeoutLength) {
  if ((WiFiGenericClass::getMode() & WIFI_MODE_STA) == 0) return WL_DISCONNECTED;
  unsigned long start = millis();
  while ((!status() || status() >= WL_DISCONNECTED) && (millis() - start) < timeoutLength) {
    delay(100);
  }
  return status();
}

bool STAClass::setAutoReconnect(bool autoReconnect) {
  _autoReconnect = autoReconnect;
  return true;
}

bool STAClass::getAutoReconnect() {
  return _autoReconnect;
}

bool STAClass::setInactiveTime(uint16_t seconds) {
  if (seconds < 3) return false;
  s.inactiveTime = seconds;
  return true;
}

uint16_t STAClass::getInactiveTime() {
  return s.inactiveTime;
}

void STAClass::setMinSecurity(wifi_auth_mode_t minSecurity) {
  _minSecurity = minSecurity;
}

void STAClass::setScanMethod(wifi_scan_method_t scanMethod) {
  _scanMethod = scanMethod;
}

void STAClass::setSortMethod(wifi_sort_method_t sortMethod) {
  _sortMethod = sortMethod;
}

String STAClass::SSID() const {
  return String(s.ssid);
}

String STAClass::psk() const {
  return String(s.pass);
}

uint8_t *STAClass::BSSID(uint8_t *bssid) {
  static uint8_t buf[6];
  uint8_t *out = bssid ? bssid : buf;
  wifisim::fakeBssid(s.ssid, out);
  return out;
}

String STAClass::BSSIDstr() {
  uint8_t b[6];
  BSSID(b);
  char str[18];
  snprintf(str, sizeof(str), "%02X:%02X:%02X:%02X:%02X:%02X", b[0], b[1], b[2], b[3], b[4], b[5]);
  return String(str);
}

int8_t STAClass::RSSI() {
  wifisim::Lock lock;
  if (s.phase != Phase::WaitIp && s.phase != Phase::Up) return 0;
  queryState();
  return s.rssi;
}

// WiFiSTAClass: forwards to STA and adds the address getters.

wl_status_t WiFiSTAClass::begin(const char *ssid, const char *passphrase, int32_t channel, const uint8_t *bssid, bool tryConnect) {
  if (!STA.begin()) return WL_CONNECT_FAILED;
  if (!STA.connect(ssid, passphrase, channel, bssid, tryConnect)) return WL_CONNECT_FAILED;
  return STA.status();
}

#if CONFIG_ESP_WIFI_ENTERPRISE_SUPPORT
// WiFiMulti links against this overload; the simulated networks are open or WPA2-PSK, so there is no RADIUS server to join.
wl_status_t WiFiSTAClass::begin(
  const char *, wpa2_auth_method_t, const char *, const char *, const char *, const char *, const char *, const char *, int, int32_t, const uint8_t *, bool
) {
  return WL_CONNECT_FAILED;
}
#endif

wl_status_t WiFiSTAClass::begin() {
  if (!STA.begin(true)) return WL_CONNECT_FAILED;
  return STA.status();
}

bool WiFiSTAClass::reconnect() {
  return STA.reconnect();
}

bool WiFiSTAClass::disconnectAsync(bool wifioff, bool eraseap) {
  return disconnect(wifioff, eraseap, 0);
}

bool WiFiSTAClass::disconnect(bool wifioff, bool eraseap, unsigned long timeoutLength) {
  if (!STA.disconnect(eraseap, timeoutLength)) return false;
  return wifioff ? STA.end() : true;
}

bool WiFiSTAClass::eraseAP(void) {
  return STA.erase();
}

// Only the reported address changes: the virtual link keeps its DHCP lease.
bool WiFiSTAClass::config(IPAddress local_ip, IPAddress gateway, IPAddress subnet, IPAddress dns1, IPAddress dns2) {
  // handle Arduino ordering of parameters: ip, dns, gw, subnet
  if (local_ip.type() == IPv4 && local_ip != INADDR_NONE && subnet[0] != 255) {
    IPAddress tmp = dns1;
    dns1 = gateway;
    gateway = subnet;
    subnet = (tmp != INADDR_NONE) ? tmp : IPAddress(255, 255, 255, 0);
  }
  wifisim::Lock lock;
  s.hasStatic = local_ip != INADDR_NONE;
  s.ip = local_ip;
  s.gateway = gateway;
  s.mask = subnet;
  s.dns1 = dns1;
  s.dns2 = dns2;
  return true;
}

bool WiFiSTAClass::config(IPAddress local_ip, IPAddress dns) {
  if (local_ip == INADDR_NONE) return config(INADDR_NONE, INADDR_NONE, INADDR_NONE);
  if (local_ip.type() != IPv4) return false;
  IPAddress gw(local_ip);
  gw[3] = 1;
  if (dns == INADDR_NONE) dns = gw;
  return config(local_ip, gw, IPAddress(255, 255, 255, 0), dns);
}

bool WiFiSTAClass::setDNS(IPAddress dns1, IPAddress dns2) {
  wifisim::Lock lock;
  s.dns1 = dns1;
  s.dns2 = dns2;
  return true;
}

bool WiFiSTAClass::bandwidth(wifi_bandwidth_t bandwidth) {
  return STA.bandwidth(bandwidth);
}

bool WiFiSTAClass::isConnected() {
  return STA.status() == WL_CONNECTED;
}

void WiFiSTAClass::setMinSecurity(wifi_auth_mode_t minSecurity) {
  STA.setMinSecurity(minSecurity);
}

void WiFiSTAClass::setScanMethod(wifi_scan_method_t scanMethod) {
  STA.setScanMethod(scanMethod);
}

void WiFiSTAClass::setSortMethod(wifi_sort_method_t sortMethod) {
  STA.setSortMethod(sortMethod);
}

wl_status_t WiFiSTAClass::status() {
  return STA.status();
}

String WiFiSTAClass::SSID() const {
  return STA.SSID();
}

String WiFiSTAClass::psk() const {
  return STA.psk();
}

uint8_t *WiFiSTAClass::BSSID(uint8_t *bssid) {
  return STA.BSSID(bssid);
}

String WiFiSTAClass::BSSIDstr() {
  return STA.BSSIDstr();
}

int8_t WiFiSTAClass::RSSI() {
  return STA.RSSI();
}

uint8_t WiFiSTAClass::waitForConnectResult(unsigned long timeoutLength) {
  return STA.waitForConnectResult(timeoutLength);
}

bool WiFiSTAClass::setAutoReconnect(bool autoReconnect) {
  return STA.setAutoReconnect(autoReconnect);
}

bool WiFiSTAClass::getAutoReconnect() {
  return STA.getAutoReconnect();
}

IPAddress WiFiSTAClass::localIP() {
  wifisim::Lock lock;
  esp_netif_ip_info_t info;
  fillIpInfo(info);
  return IPAddress(info.ip.addr);
}

uint8_t *WiFiSTAClass::macAddress(uint8_t *mac) {
  if (mac) wifisim::baseMac(mac);
  return mac;
}

String WiFiSTAClass::macAddress() {
  uint8_t m[6];
  wifisim::baseMac(m);
  char str[18];
  snprintf(str, sizeof(str), "%02X:%02X:%02X:%02X:%02X:%02X", m[0], m[1], m[2], m[3], m[4], m[5]);
  return String(str);
}

IPAddress WiFiSTAClass::subnetMask() {
  wifisim::Lock lock;
  esp_netif_ip_info_t info;
  fillIpInfo(info);
  return IPAddress(info.netmask.addr);
}

IPAddress WiFiSTAClass::gatewayIP() {
  wifisim::Lock lock;
  esp_netif_ip_info_t info;
  fillIpInfo(info);
  return IPAddress(info.gw.addr);
}

IPAddress WiFiSTAClass::dnsIP(uint8_t dns_no) {
  wifisim::Lock lock;
  IPAddress configured = dns_no == 0 ? s.dns1 : s.dns2;
  if (configured != INADDR_NONE) return configured;
  if (!sim_net_netif() || STA.status() != WL_CONNECTED) return IPAddress();
  esp_netif_dns_info_t dns;
  if (esp_netif_get_dns_info(sim_net_netif(), dns_no == 0 ? ESP_NETIF_DNS_MAIN : ESP_NETIF_DNS_BACKUP, &dns) != ESP_OK) return IPAddress();
  return IPAddress(dns.ip.u_addr.ip4.addr);
}

IPAddress WiFiSTAClass::broadcastIP() {
  return WiFiGenericClass::calculateBroadcast(localIP(), subnetMask());
}

IPAddress WiFiSTAClass::networkID() {
  return WiFiGenericClass::calculateNetworkID(localIP(), subnetMask());
}

uint8_t WiFiSTAClass::subnetCIDR() {
  return WiFiGenericClass::calculateSubnetCIDR(subnetMask());
}

#if CONFIG_LWIP_IPV6
bool WiFiSTAClass::enableIPv6(bool) {
  return false;
}

IPAddress WiFiSTAClass::linkLocalIPv6() {
  return IPAddress(IPv6);
}

IPAddress WiFiSTAClass::globalIPv6() {
  return IPAddress(IPv6);
}
#endif


const char *STAClass::disconnectReasonName(wifi_err_reason_t reason) {
  switch (reason) {
    //ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(2,0,7)
    case WIFI_REASON_UNSPECIFIED:                        return "UNSPECIFIED";
    case WIFI_REASON_AUTH_EXPIRE:                        return "AUTH_EXPIRE";
    case WIFI_REASON_AUTH_LEAVE:                         return "AUTH_LEAVE";
    case WIFI_REASON_ASSOC_EXPIRE:                       return "ASSOC_EXPIRE";
    case WIFI_REASON_ASSOC_TOOMANY:                      return "ASSOC_TOOMANY";
    case WIFI_REASON_NOT_AUTHED:                         return "NOT_AUTHED";
    case WIFI_REASON_NOT_ASSOCED:                        return "NOT_ASSOCED";
    case WIFI_REASON_ASSOC_LEAVE:                        return "ASSOC_LEAVE";
    case WIFI_REASON_ASSOC_NOT_AUTHED:                   return "ASSOC_NOT_AUTHED";
    case WIFI_REASON_DISASSOC_PWRCAP_BAD:                return "DISASSOC_PWRCAP_BAD";
    case WIFI_REASON_DISASSOC_SUPCHAN_BAD:               return "DISASSOC_SUPCHAN_BAD";
    case WIFI_REASON_BSS_TRANSITION_DISASSOC:            return "BSS_TRANSITION_DISASSOC";
    case WIFI_REASON_IE_INVALID:                         return "IE_INVALID";
    case WIFI_REASON_MIC_FAILURE:                        return "MIC_FAILURE";
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:             return "4WAY_HANDSHAKE_TIMEOUT";
    case WIFI_REASON_GROUP_KEY_UPDATE_TIMEOUT:           return "GROUP_KEY_UPDATE_TIMEOUT";
    case WIFI_REASON_IE_IN_4WAY_DIFFERS:                 return "IE_IN_4WAY_DIFFERS";
    case WIFI_REASON_GROUP_CIPHER_INVALID:               return "GROUP_CIPHER_INVALID";
    case WIFI_REASON_PAIRWISE_CIPHER_INVALID:            return "PAIRWISE_CIPHER_INVALID";
    case WIFI_REASON_AKMP_INVALID:                       return "AKMP_INVALID";
    case WIFI_REASON_UNSUPP_RSN_IE_VERSION:              return "UNSUPP_RSN_IE_VERSION";
    case WIFI_REASON_INVALID_RSN_IE_CAP:                 return "INVALID_RSN_IE_CAP";
    case WIFI_REASON_802_1X_AUTH_FAILED:                 return "802_1X_AUTH_FAILED";
    case WIFI_REASON_CIPHER_SUITE_REJECTED:              return "CIPHER_SUITE_REJECTED";
    case WIFI_REASON_TDLS_PEER_UNREACHABLE:              return "TDLS_PEER_UNREACHABLE";
    case WIFI_REASON_TDLS_UNSPECIFIED:                   return "TDLS_UNSPECIFIED";
    case WIFI_REASON_SSP_REQUESTED_DISASSOC:             return "SSP_REQUESTED_DISASSOC";
    case WIFI_REASON_NO_SSP_ROAMING_AGREEMENT:           return "NO_SSP_ROAMING_AGREEMENT";
    case WIFI_REASON_BAD_CIPHER_OR_AKM:                  return "BAD_CIPHER_OR_AKM";
    case WIFI_REASON_NOT_AUTHORIZED_THIS_LOCATION:       return "NOT_AUTHORIZED_THIS_LOCATION";
    case WIFI_REASON_SERVICE_CHANGE_PERCLUDES_TS:        return "SERVICE_CHANGE_PERCLUDES_TS";
    case WIFI_REASON_UNSPECIFIED_QOS:                    return "UNSPECIFIED_QOS";
    case WIFI_REASON_NOT_ENOUGH_BANDWIDTH:               return "NOT_ENOUGH_BANDWIDTH";
    case WIFI_REASON_MISSING_ACKS:                       return "MISSING_ACKS";
    case WIFI_REASON_EXCEEDED_TXOP:                      return "EXCEEDED_TXOP";
    case WIFI_REASON_STA_LEAVING:                        return "STA_LEAVING";
    case WIFI_REASON_END_BA:                             return "END_BA";
    case WIFI_REASON_UNKNOWN_BA:                         return "UNKNOWN_BA";
    case WIFI_REASON_TIMEOUT:                            return "TIMEOUT";
    case WIFI_REASON_PEER_INITIATED:                     return "PEER_INITIATED";
    case WIFI_REASON_AP_INITIATED:                       return "AP_INITIATED";
    case WIFI_REASON_INVALID_FT_ACTION_FRAME_COUNT:      return "INVALID_FT_ACTION_FRAME_COUNT";
    case WIFI_REASON_INVALID_PMKID:                      return "INVALID_PMKID";
    case WIFI_REASON_INVALID_MDE:                        return "INVALID_MDE";
    case WIFI_REASON_INVALID_FTE:                        return "INVALID_FTE";
    case WIFI_REASON_TRANSMISSION_LINK_ESTABLISH_FAILED: return "TRANSMISSION_LINK_ESTABLISH_FAILED";
    case WIFI_REASON_ALTERATIVE_CHANNEL_OCCUPIED:        return "ALTERATIVE_CHANNEL_OCCUPIED";
    case WIFI_REASON_BEACON_TIMEOUT:                     return "BEACON_TIMEOUT";
    case WIFI_REASON_NO_AP_FOUND:                        return "NO_AP_FOUND";
    case WIFI_REASON_AUTH_FAIL:                          return "AUTH_FAIL";
    case WIFI_REASON_ASSOC_FAIL:                         return "ASSOC_FAIL";
    case WIFI_REASON_HANDSHAKE_TIMEOUT:                  return "HANDSHAKE_TIMEOUT";
    case WIFI_REASON_CONNECTION_FAIL:                    return "CONNECTION_FAIL";
    case WIFI_REASON_AP_TSF_RESET:                       return "AP_TSF_RESET";
    case WIFI_REASON_ROAMING:                            return "ROAMING";
    case WIFI_REASON_ASSOC_COMEBACK_TIME_TOO_LONG:       return "ASSOC_COMEBACK_TIME_TOO_LONG";
    default:                                             return "";
  }
}

#endif /* SOC_WIFI_SUPPORTED */
