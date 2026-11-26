// PHY of the virtual network: QEMU's OpenCores Ethernet has no cable to lose, so the link is always
// up at 100 Mbit/s full duplex. Replaces the DP83848 driver, which only the classic ESP32 libraries ship.
#include <stdlib.h>

#include "esp_eth_driver.h"
#include "esp_eth_phy.h"

typedef struct {
  esp_eth_phy_t parent;
  esp_eth_mediator_t *eth;
  eth_link_t link;
} sim_phy_t;

static esp_err_t report_link(esp_eth_phy_t *phy) {
  sim_phy_t *p = __containerof(phy, sim_phy_t, parent);
  if (!p->eth || p->link == ETH_LINK_UP) return ESP_OK;
  p->eth->on_state_changed(p->eth, ETH_STATE_SPEED, (void *)ETH_SPEED_100M);
  p->eth->on_state_changed(p->eth, ETH_STATE_DUPLEX, (void *)ETH_DUPLEX_FULL);
  p->eth->on_state_changed(p->eth, ETH_STATE_PAUSE, (void *)0);
  p->link = ETH_LINK_UP;
  return p->eth->on_state_changed(p->eth, ETH_STATE_LINK, (void *)ETH_LINK_UP);
}

static esp_err_t set_mediator(esp_eth_phy_t *phy, esp_eth_mediator_t *eth) {
  __containerof(phy, sim_phy_t, parent)->eth = eth;
  return ESP_OK;
}

static esp_err_t ok(esp_eth_phy_t *phy) {
  (void)phy;
  return ESP_OK;
}

static esp_err_t init(esp_eth_phy_t *phy) {
  __containerof(phy, sim_phy_t, parent)->link = ETH_LINK_DOWN;
  return ESP_OK;
}

static esp_err_t autonego_ctrl(esp_eth_phy_t *phy, eth_phy_autoneg_cmd_t cmd, bool *enabled) {
  (void)phy;
  (void)cmd;
  if (enabled) *enabled = true;
  return ESP_OK;
}

// esp_eth_stop() forces the link down; remembering it lets the next start report "link up" again,
// which is what restarts DHCP after a WiFi reconnect.
static esp_err_t set_link(esp_eth_phy_t *phy, eth_link_t link) {
  sim_phy_t *p = __containerof(phy, sim_phy_t, parent);
  if (p->link == link) return ESP_OK;
  p->link = link;
  return p->eth ? p->eth->on_state_changed(p->eth, ETH_STATE_LINK, (void *)link) : ESP_OK;
}

static esp_err_t pwrctl(esp_eth_phy_t *phy, bool enable) {
  (void)phy;
  (void)enable;
  return ESP_OK;
}

static esp_err_t set_addr(esp_eth_phy_t *phy, uint32_t addr) {
  (void)phy;
  (void)addr;
  return ESP_OK;
}

static esp_err_t get_addr(esp_eth_phy_t *phy, uint32_t *addr) {
  (void)phy;
  *addr = 1;
  return ESP_OK;
}

static esp_err_t advertise_pause(esp_eth_phy_t *phy, uint32_t ability) {
  (void)phy;
  (void)ability;
  return ESP_OK;
}

static esp_err_t loopback(esp_eth_phy_t *phy, bool enable) {
  (void)phy;
  return enable ? ESP_ERR_NOT_SUPPORTED : ESP_OK;
}

static esp_err_t set_speed(esp_eth_phy_t *phy, eth_speed_t speed) {
  (void)phy;
  return speed == ETH_SPEED_100M ? ESP_OK : ESP_ERR_NOT_SUPPORTED;
}

static esp_err_t set_duplex(esp_eth_phy_t *phy, eth_duplex_t duplex) {
  (void)phy;
  return duplex == ETH_DUPLEX_FULL ? ESP_OK : ESP_ERR_NOT_SUPPORTED;
}

static esp_err_t custom_ioctl(esp_eth_phy_t *phy, int cmd, void *data) {
  (void)phy;
  (void)cmd;
  (void)data;
  return ESP_ERR_NOT_SUPPORTED;
}

static esp_err_t del(esp_eth_phy_t *phy) {
  free(__containerof(phy, sim_phy_t, parent));
  return ESP_OK;
}

esp_eth_phy_t *sim_eth_phy_new(void) {
  sim_phy_t *p = calloc(1, sizeof(sim_phy_t));
  if (!p) return NULL;
  p->parent.set_mediator = set_mediator;
  p->parent.reset = ok;
  p->parent.reset_hw = ok;
  p->parent.init = init;
  p->parent.deinit = ok;
  p->parent.autonego_ctrl = autonego_ctrl;
  p->parent.get_link = report_link;
  p->parent.set_link = set_link;
  p->parent.pwrctl = pwrctl;
  p->parent.set_addr = set_addr;
  p->parent.get_addr = get_addr;
  p->parent.advertise_pause_ability = advertise_pause;
  p->parent.loopback = loopback;
  p->parent.set_speed = set_speed;
  p->parent.set_duplex = set_duplex;
  p->parent.custom_ioctl = custom_ioctl;
  p->parent.del = del;
  return &p->parent;
}
