#include "sim_net.h"

#include <string.h>

#include "Network.h"
#include "esp_eth.h"
#include "esp_mac.h"
#include "sim_mbox.h"

extern "C" esp_eth_mac_t *esp_eth_mac_new_openeth(const eth_mac_config_t *config);
extern "C" esp_eth_phy_t *sim_eth_phy_new(void);

static esp_netif_t *s_netif;
static esp_eth_handle_t s_eth;
static bool s_up;
static volatile bool s_has_ip;
static SimNetIpHandler s_ip_handler;
static uint8_t s_mac[6];
static bool s_mac_ready;

static void load_mac() {
  if (s_mac_ready) return;
  s_mac_ready = true;
  size_t n = 0;
  if (sim_mbox_call(SIM_OP_MAC, nullptr, 0, s_mac, sizeof(s_mac), &n) != SIM_MBOX_NO_SIM && n == 6) {
    esp_base_mac_addr_set(s_mac);
  } else {
    esp_read_mac(s_mac, ESP_MAC_WIFI_STA);
  }
}

void sim_net_mac(uint8_t mac[6]) {
  load_mac();
  memcpy(mac, s_mac, 6);
}

static void on_ip_event(void *, esp_event_base_t, int32_t id, void *data) {
  if (id == IP_EVENT_ETH_GOT_IP) {
    auto *info = (ip_event_got_ip_t *)data;
    uint32_t ip = info->ip_info.ip.addr;
    sim_mbox_call(SIM_OP_WIFI_IP, &ip, sizeof(ip), nullptr, 0, nullptr);
    s_has_ip = true;
    if (s_ip_handler) s_ip_handler(true, info);
  } else if (id == IP_EVENT_ETH_LOST_IP) {
    s_has_ip = false;
    if (s_ip_handler) s_ip_handler(false, (ip_event_got_ip_t *)data);
  }
}

static bool install() {
  if (s_eth) return true;
  load_mac();
  Network.begin();
  esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_GOT_IP, on_ip_event, nullptr);
  esp_event_handler_register(IP_EVENT, IP_EVENT_ETH_LOST_IP, on_ip_event, nullptr);

  esp_netif_config_t cfg = ESP_NETIF_DEFAULT_ETH();
  s_netif = esp_netif_new(&cfg);
  char host[16];
  snprintf(host, sizeof(host), "esp32-%02X%02X%02X", s_mac[3], s_mac[4], s_mac[5]);
  esp_netif_set_hostname(s_netif, host);

  eth_mac_config_t mac_cfg = ETH_MAC_DEFAULT_CONFIG();
  esp_eth_mac_t *mac = esp_eth_mac_new_openeth(&mac_cfg);
  esp_eth_phy_t *phy = sim_eth_phy_new();
  esp_eth_config_t eth_cfg = ETH_DEFAULT_CONFIG(mac, phy);
  if (esp_eth_driver_install(&eth_cfg, &s_eth) != ESP_OK) {
    s_eth = nullptr;
    return false;
  }
  // Same MAC the station would have, so the router sees the board's WiFi address
  esp_eth_ioctl(s_eth, ETH_CMD_S_MAC_ADDR, s_mac);
  esp_netif_attach(s_netif, esp_eth_new_netif_glue(s_eth));
  return true;
}

bool sim_net_up(void) {
  if (!install()) return false;
  if (!s_up) s_up = esp_eth_start(s_eth) == ESP_OK;
  return s_up;
}

void sim_net_down(void) {
  if (!s_up) return;
  s_up = false;
  s_has_ip = false;
  esp_eth_stop(s_eth);
}

bool sim_net_is_up(void) { return s_up; }
bool sim_net_has_ip(void) { return s_has_ip; }
esp_netif_t *sim_net_netif(void) { return s_netif; }
void sim_net_on_ip(SimNetIpHandler handler) { s_ip_handler = handler; }
