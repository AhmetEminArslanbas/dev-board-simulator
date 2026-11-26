// Simulated BLE peripheral (GATT server): the server-side API of the arduino-esp32 BLE library. The GATT table, values,
// advertising and link events go through the simulator mailbox (sim_mbox.h) to the simulated BLE phone. The central role
// (BLEScan, BLEClient, BLEAdvertisedDevice) is not available.
#pragma once

#include <Arduino.h>
#include <esp_bt.h>
#include <stdint.h>

#include <vector>

#include "sdkconfig.h"

#if defined(CONFIG_BLUEDROID_ENABLED)
#include <esp_gatts_api.h>
typedef esp_ble_gatts_cb_param_t BleSimConnParam;
#elif defined(CONFIG_NIMBLE_ENABLED)
#include <host/ble_gap.h>
typedef ble_gap_conn_desc BleSimConnParam;
#else
#error "BLE needs a chip with Bluetooth LE (ESP32 or ESP32-C3)"
#endif

#ifndef ESP_GATT_PERM_READ
#define ESP_GATT_PERM_READ  (1 << 0)
#define ESP_GATT_PERM_WRITE (1 << 4)
#endif

class BLEServer;
class BLEService;
class BLECharacteristic;
class BLEDescriptor;
class BLEAdvertising;

/** 16, 32 or 128 bit UUID; kept as 128 bits (most significant byte first) once parsed. */
class BLEUUID {
public:
  BLEUUID();
  BLEUUID(String uuid);
  BLEUUID(uint16_t uuid);
  BLEUUID(uint32_t uuid);
  BLEUUID(uint8_t *pData, size_t size, bool msbFirst);
  BLEUUID(uint32_t first, uint16_t second, uint16_t third, uint64_t fourth);

  uint8_t bitSize() const;
  bool equals(const BLEUUID &uuid) const;
  BLEUUID to128() const;
  BLEUUID to16() const;
  String toString() const;
  static BLEUUID fromString(String uuid);
  bool operator==(const BLEUUID &rhs) const;
  bool operator!=(const BLEUUID &rhs) const;

  const uint8_t *bytes() const {
    return m_bytes;
  }

private:
  void setShort(uint32_t value, uint8_t bits);

  uint8_t m_bytes[16];
  uint8_t m_bits;
  bool m_set;
};

class BLEAddress {
public:
  BLEAddress();
  BLEAddress(uint8_t address[6], uint8_t type = 0);
  BLEAddress(const String &stringAddress, uint8_t type = 0);

  bool equals(const BLEAddress &other) const;
  bool operator==(const BLEAddress &other) const;
  bool operator!=(const BLEAddress &other) const;
  uint8_t *getNative();
  uint8_t getType() const;
  String toString() const;

private:
  uint8_t m_address[6];
  uint8_t m_type;
};

class BLEDescriptorCallbacks {
public:
  virtual ~BLEDescriptorCallbacks() {}
  virtual void onRead(BLEDescriptor *) {}
  virtual void onWrite(BLEDescriptor *) {}
};

class BLEDescriptor {
public:
  BLEDescriptor(const char *uuid, uint16_t max_len = 100);
  BLEDescriptor(BLEUUID uuid, uint16_t max_len = 100);
  virtual ~BLEDescriptor();

  BLEUUID getUUID() const;
  uint8_t *getValue() const;
  size_t getLength() const;
  void setValue(const uint8_t *data, size_t size);
  void setValue(const String &value);
  void setAccessPermissions(uint16_t perm);
  void setCallbacks(BLEDescriptorCallbacks *pCallbacks);
  BLECharacteristic *getCharacteristic() const;
  uint16_t getHandle() const;

private:
  friend class BLECharacteristic;

  BLEUUID m_uuid;
  uint8_t *m_value;
  size_t m_length;
  uint16_t m_capacity;
  uint16_t m_permissions;
  BLEDescriptorCallbacks *m_callbacks;
  BLECharacteristic *m_characteristic;
};

/** Client characteristic configuration (0x2902): notifications and indications switched on by the client. */
class BLE2902 : public BLEDescriptor {
public:
  BLE2902();
  bool getNotifications();
  bool getIndications();
  void setNotifications(bool flag);
  void setIndications(bool flag);
};

/** Characteristic user description (0x2901). */
class BLE2901 : public BLEDescriptor {
public:
  BLE2901();
  void setDescription(const String &desc);
};

class BLECharacteristicCallbacks {
public:
  typedef enum {
    SUCCESS_INDICATE,
    SUCCESS_NOTIFY,
    ERROR_INDICATE_DISABLED,
    ERROR_NOTIFY_DISABLED,
    ERROR_GATT,
    ERROR_NO_CLIENT,
    ERROR_NO_SUBSCRIBER,
    ERROR_INDICATE_TIMEOUT,
    ERROR_INDICATE_FAILURE
  } Status;

  virtual ~BLECharacteristicCallbacks() {}
  virtual void onRead(BLECharacteristic *) {}
  virtual void onWrite(BLECharacteristic *) {}
  virtual void onNotify(BLECharacteristic *) {}
  virtual void onStatus(BLECharacteristic *, Status, uint32_t) {}
  virtual void onRead(BLECharacteristic *, BleSimConnParam *) {}
  virtual void onWrite(BLECharacteristic *, BleSimConnParam *) {}
#if defined(CONFIG_NIMBLE_ENABLED)
  virtual void onSubscribe(BLECharacteristic *, ble_gap_conn_desc *, uint16_t) {}
#endif
};

class BLECharacteristic {
public:
  static constexpr uint32_t PROPERTY_READ = 1 << 0;
  static constexpr uint32_t PROPERTY_WRITE = 1 << 1;
  static constexpr uint32_t PROPERTY_NOTIFY = 1 << 2;
  static constexpr uint32_t PROPERTY_BROADCAST = 1 << 3;
  static constexpr uint32_t PROPERTY_INDICATE = 1 << 4;
  static constexpr uint32_t PROPERTY_WRITE_NR = 1 << 5;
  static constexpr uint32_t PROPERTY_READ_ENC = 0;
  static constexpr uint32_t PROPERTY_READ_AUTHEN = 0;
  static constexpr uint32_t PROPERTY_READ_AUTHOR = 0;
  static constexpr uint32_t PROPERTY_WRITE_ENC = 0;
  static constexpr uint32_t PROPERTY_WRITE_AUTHEN = 0;
  static constexpr uint32_t PROPERTY_WRITE_AUTHOR = 0;

  BLECharacteristic(const char *uuid, uint32_t properties = 0);
  BLECharacteristic(BLEUUID uuid, uint32_t properties = 0);
  virtual ~BLECharacteristic() {}

  void addDescriptor(BLEDescriptor *pDescriptor);
  BLEDescriptor *getDescriptorByUUID(const char *descriptorUUID) const;
  BLEDescriptor *getDescriptorByUUID(BLEUUID descriptorUUID) const;
  BLEUUID getUUID() const;
  String getValue() const;
  uint8_t *getData();
  size_t getLength() const;
  void indicate();
  void notify(bool is_notification = true);
  void setCallbacks(BLECharacteristicCallbacks *pCallbacks);
  void setValue(const uint8_t *data, size_t size);
  void setValue(const String &value);
  void setValue(uint16_t data16);
  void setValue(uint32_t data32);
  void setValue(int data32);
  void setValue(float data32);
  void setValue(double data64);
  uint16_t getHandle() const;
  void setAccessPermissions(uint16_t perm);
  uint16_t getProperties() const;

private:
  friend class BLEServer;
  friend class BLEService;

  void sendValue();
  void applySubscription(uint8_t flags);
  size_t pack(uint8_t *buffer) const;

  BLEUUID m_uuid;
  uint16_t m_properties;
  uint16_t m_id;
  String m_value;
  uint8_t m_subscribed;
  BLECharacteristicCallbacks *m_callbacks;
  BLEService *m_service;
  std::vector<BLEDescriptor *> m_descriptors;
};

class BLEService {
public:
  BLEService(BLEUUID uuid);

  void addCharacteristic(BLECharacteristic *pCharacteristic);
  BLECharacteristic *createCharacteristic(const char *uuid, uint32_t properties);
  BLECharacteristic *createCharacteristic(BLEUUID uuid, uint32_t properties);
  BLECharacteristic *getCharacteristic(const char *uuid);
  BLECharacteristic *getCharacteristic(BLEUUID uuid);
  BLEUUID getUUID();
  BLEServer *getServer();
  bool start();
  void stop();
  uint16_t getHandle();

private:
  friend class BLEServer;

  BLEUUID m_uuid;
  BLEServer *m_server;
  bool m_started;
  std::vector<BLECharacteristic *> m_characteristics;
};

class BLEServerCallbacks {
public:
  virtual ~BLEServerCallbacks() {}
  virtual void onConnect(BLEServer *) {}
  virtual void onDisconnect(BLEServer *) {}
  virtual void onConnect(BLEServer *, BleSimConnParam *) {}
  virtual void onDisconnect(BLEServer *, BleSimConnParam *) {}
#if defined(CONFIG_BLUEDROID_ENABLED)
  virtual void onMtuChanged(BLEServer *, esp_ble_gatts_cb_param_t *) {}
#else
  virtual void onMtuChanged(BLEServer *, ble_gap_conn_desc *, uint16_t) {}
#endif
};

class BLEServer {
public:
  BLEServer();

  uint32_t getConnectedCount();
  BLEService *createService(const char *uuid);
  BLEService *createService(BLEUUID uuid, uint32_t numHandles = 15, uint8_t inst_id = 0);
  BLEAdvertising *getAdvertising();
  void setCallbacks(BLEServerCallbacks *pCallbacks);
  void startAdvertising();
  void removeService(BLEService *service);
  BLEService *getServiceByUUID(const char *uuid);
  BLEService *getServiceByUUID(BLEUUID uuid);
  void start();
  bool isStarted();
  void advertiseOnDisconnect(bool enable);
  int disconnect(uint16_t connId);
  uint16_t getConnId();
  uint16_t getPeerMTU(uint16_t connId);

  // Used by the library itself.
  void uploadGatt();
  void dispatchEvent(const uint8_t *event, size_t length);
  BLECharacteristic *findCharacteristic(uint16_t id);

private:
  void handleConnected(const uint8_t *event, size_t length);
  void handleDisconnected();
  void handleWrite(const uint8_t *event, size_t length);
  void handleSubscribe(const uint8_t *event, size_t length);
  void handleRead(const uint8_t *event, size_t length);

  std::vector<BLEService *> m_services;
  BLEServerCallbacks *m_callbacks;
  uint32_t m_connectedCount;
  uint16_t m_connId;
  uint16_t m_peerMtu;
  uint8_t m_peerAddress[6];
  bool m_started;
  bool m_advertiseOnDisconnect;
};

class BLEAdvertising {
public:
  BLEAdvertising();

  void addServiceUUID(BLEUUID serviceUUID);
  void addServiceUUID(const char *serviceUUID);
  bool removeServiceUUID(BLEUUID serviceUUID);
  bool removeServiceUUID(const char *serviceUUID);
  bool start(uint32_t duration = 0, void (*advCompleteCB)(BLEAdvertising *pAdv) = nullptr);
  bool stop();
  void reset();
  void setScanResponse(bool);
  void setMinPreferred(uint16_t);
  void setMaxPreferred(uint16_t);
  void setMinInterval(uint16_t);
  void setMaxInterval(uint16_t);
  void setAppearance(uint16_t);
  bool isAdvertising();

private:
  std::vector<BLEUUID> m_uuids;
  bool m_advertising;
};

class BLEDevice {
public:
  static bool init(String deviceName = "");
  static void deinit(bool release_memory = false);
  static BLEServer *createServer();
  static BLEServer *getServer();
  static BLEAdvertising *getAdvertising();
  static void startAdvertising();
  static void stopAdvertising();
  static BLEAddress getAddress();
  static esp_err_t setMTU(uint16_t mtu);
  static uint16_t getMTU();
  static bool getInitialized();
  static String getDeviceName();
  static void setPower(esp_power_level_t powerLevel, esp_ble_power_type_t powerType = ESP_BLE_PWR_TYPE_DEFAULT);
  static int getPower(esp_ble_power_type_t powerType = ESP_BLE_PWR_TYPE_DEFAULT);
};

/** Nothing of the real BLEUtils is needed by server sketches; the class only exists so the header can be included. */
class BLEUtils {};
