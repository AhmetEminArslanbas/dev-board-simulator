#pragma once

#include <Arduino.h>

#include "BtCompat.h"

/** A Bluetooth device address (same interface as the arduino-esp32 class). */
class BTAddress {
public:
  BTAddress();
  BTAddress(esp_bd_addr_t address);
  BTAddress(String stringAddress);
  bool equals(BTAddress otherAddress);
  operator bool() const;

  esp_bd_addr_t *getNative() const;
  String toString(bool capital = false) const;

private:
  esp_bd_addr_t m_address;
};
