#include "BTAddress.h"

#include <stdio.h>
#include <string.h>

BTAddress::BTAddress() {
  memset(m_address, 0, ESP_BD_ADDR_LEN);
}

BTAddress::BTAddress(esp_bd_addr_t address) {
  memcpy(m_address, address, ESP_BD_ADDR_LEN);
}

BTAddress::BTAddress(String stringAddress) {
  memset(m_address, 0, ESP_BD_ADDR_LEN);
  if (stringAddress.length() != 17) return;
  unsigned data[6];
  if (sscanf(stringAddress.c_str(), "%x:%x:%x:%x:%x:%x", &data[0], &data[1], &data[2], &data[3], &data[4], &data[5]) != 6) return;
  for (int i = 0; i < 6; i++) m_address[i] = (uint8_t)data[i];
}

bool BTAddress::equals(BTAddress otherAddress) {
  return memcmp(otherAddress.getNative(), m_address, ESP_BD_ADDR_LEN) == 0;
}

BTAddress::operator bool() const {
  for (int i = 0; i < ESP_BD_ADDR_LEN; i++) {
    if (m_address[i]) return true;
  }
  return false;
}

esp_bd_addr_t *BTAddress::getNative() const {
  return const_cast<esp_bd_addr_t *>(&m_address);
}

String BTAddress::toString(bool capital) const {
  char text[18];
  snprintf(text, sizeof(text), capital ? "%02X:%02X:%02X:%02X:%02X:%02X" : "%02x:%02x:%02x:%02x:%02x:%02x", m_address[0], m_address[1],
           m_address[2], m_address[3], m_address[4], m_address[5]);
  return String(text);
}
