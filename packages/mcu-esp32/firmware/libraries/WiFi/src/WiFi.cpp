#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

void WiFiClass::printDiag(Print &p) {
  const char *modes[] = {"NULL", "STA", "AP", "STA+AP", "NAN"};
  p.print("Mode: ");
  p.println(modes[getMode()]);
  p.print("Channel: ");
  p.println(channel());
  p.print("SSID (");
  p.print(SSID().length());
  p.print("): ");
  p.println(SSID());
  p.print("Passphrase (");
  p.print(psk().length());
  p.print("): ");
  p.println(psk());
}

void WiFiClass::enableProv(bool status) {
  prov_enable = status;
}

bool WiFiClass::isProvEnabled() {
  return prov_enable;
}

WiFiClass WiFi;

#endif /* SOC_WIFI_SUPPORTED */
