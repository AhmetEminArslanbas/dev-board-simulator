// Virtual network of the simulated ESP32: QEMU's OpenCores Ethernet model
// (user-mode NAT to the host's network) stands in for the WiFi radio.
#pragma once

#include "esp_netif.h"
#include "esp_event.h"

typedef void (*SimNetIpHandler)(bool got_ip, const ip_event_got_ip_t *info);

// Brings the interface up once (MAC from the simulator, DHCP). Safe to call repeatedly.
bool sim_net_up(void);
// Takes the link down (open sockets fail, the address is lost).
void sim_net_down(void);
bool sim_net_is_up(void);
bool sim_net_has_ip(void);
esp_netif_t *sim_net_netif(void);
// Base MAC (station) of this board.
void sim_net_mac(uint8_t mac[6]);
void sim_net_on_ip(SimNetIpHandler handler);
