// Simulated Bluetooth Classic serial (SPP). Same API as the arduino-esp32 BluetoothSerial; the link goes through the
// simulator mailbox (sim_mbox.h) to the simulated phones and HC-05/HC-06 modules. Discovery (discover*, getChannels) and
// pairing details (SSP callbacks, bonded devices) are accepted but do nothing.
#pragma once

#include <Arduino.h>
#include <Stream.h>

#include <functional>

#include "BTAddress.h"
#include "BtCompat.h"

typedef std::function<void(const uint8_t *buffer, size_t size)> BluetoothSerialDataCb;
typedef std::function<void(uint32_t num_val)> ConfirmRequestCb;
typedef std::function<void()> KeyRequestCb;
typedef std::function<void(boolean success)> AuthCompleteCb;

class BluetoothSerial : public Stream {
public:
  BluetoothSerial() {}
  ~BluetoothSerial() {}

  bool begin(String localName = String(), bool isMaster = false, bool disableBLE = false);
  bool begin(unsigned long baud) {  // compatibility
    return begin();
  }
  int available(void);
  int peek(void);
  bool hasClient(void);
  int read(void);
  size_t write(uint8_t c);
  size_t write(const uint8_t *buffer, size_t size);
  void flush();
  void end(void);
  void memrelease() {}
  void setTimeout(int timeoutMS);
  void onData(BluetoothSerialDataCb cb);
  esp_err_t register_callback(esp_spp_cb_t callback);

  void onConfirmRequest(ConfirmRequestCb cb) {}
  void onKeyRequest(KeyRequestCb cb) {}
  void respondPasskey(uint32_t passkey) {}
  void onAuthComplete(AuthCompleteCb cb) {}
  void confirmReply(boolean confirm) {}

  void enableSSP() {}
  void enableSSP(bool inputCapability, bool outputCapability) {}
  void disableSSP() {}
  bool setPin(const char *pin, uint8_t pin_code_len);
  bool connect(String remoteName);
  bool connect(
    uint8_t remoteAddress[], int channel = 0, esp_spp_sec_t sec_mask = (ESP_SPP_SEC_ENCRYPT | ESP_SPP_SEC_AUTHENTICATE),
    esp_spp_role_t role = ESP_SPP_ROLE_MASTER
  );
  bool connect(
    const BTAddress &remoteAddress, int channel = 0, esp_spp_sec_t sec_mask = (ESP_SPP_SEC_ENCRYPT | ESP_SPP_SEC_AUTHENTICATE),
    esp_spp_role_t role = ESP_SPP_ROLE_MASTER
  ) {
    return connect(*remoteAddress.getNative(), channel, sec_mask, role);
  }
  bool connect();
  bool connected(int timeout = 0);
  bool isClosed();
  bool isReady(bool checkMaster = false, int timeout = 0);
  bool disconnect();
  bool unpairDevice(uint8_t remoteAddress[]) {
    return true;
  }

  operator bool() const {
    return true;
  }
  void getBtAddress(uint8_t *mac);
  BTAddress getBtAddressObject();
  String getBtAddressString();
  void requestRemoteName(uint8_t *remoteAddress) {}
  int getNumberOfBondedDevices() {
    return 0;
  }
  void deleteAllBondedDevices() {}

private:
  bool connectTo(uint8_t kind, const uint8_t *target, size_t length);
};
