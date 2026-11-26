// Internal helpers shared by the simulated WiFi implementation files.
#pragma once

#include "WiFi.h"

namespace wifisim {

// Starts the event system and the guard mutex once.
void init();
bool present();
void post(arduino_event_id_t id, const arduino_event_info_t *info = nullptr);
// Stable fake BSSID derived from the SSID.
void fakeBssid(const char *ssid, uint8_t out[6]);
void baseMac(uint8_t mac[6]);
int32_t staChannel();
// Channel the radio is on: the access point's while connected, otherwise the one set by WiFi.setChannel (default 1).
int32_t radioChannel();
void setManualChannel(uint8_t channel);

class Lock {
public:
  Lock();
  ~Lock();
};

}  // namespace wifisim
