// Simulated BLE peripheral. The GATT table is uploaded to the simulator (SIM_OP_BLE_GATT_*) whenever a service starts or
// advertising starts, every setValue() is sent (SIM_OP_BLE_VALUE) so the simulator answers reads on its own, and a poll
// task delivers link, write, subscription and read events (SIM_OP_BLE_POLL) to the sketch's callbacks.
#include "BleSim.h"

#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <freertos/task.h>
#include <string.h>

#include "sim_mbox.h"

namespace {

constexpr size_t kTxMax = 1024;
constexpr size_t kValueMax = 512;
constexpr size_t kDescriptorMax = 64;
constexpr size_t kAdvUuidMax = 8;
constexpr size_t kNameMax = 29;
constexpr size_t kEventMax = 1 + 2 + kValueMax + 8;
constexpr uint8_t kEventConnected = 1;
constexpr uint8_t kEventDisconnected = 2;
constexpr uint8_t kEventWrite = 3;
constexpr uint8_t kEventSubscribe = 4;
constexpr uint8_t kEventRead = 5;
constexpr uint8_t kSubNotify = 1;
constexpr uint8_t kSubIndicate = 2;
constexpr uint16_t kDefaultMtu = 23;
constexpr uint16_t kConnHandle = 1;
constexpr uint8_t kBaseUuid[16] = {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0x80, 0x5f, 0x9b, 0x34, 0xfb};

BLEServer *s_server = nullptr;
BLEAdvertising *s_advertising = nullptr;
bool s_initialized = false;
bool s_taskStarted = false;
String s_name;
uint16_t s_localMtu = kDefaultMtu;
uint16_t s_nextCharacteristicId = 1;

int32_t call(uint8_t op, const void *tx, size_t length) {
  return sim_mbox_call(op, tx, length, nullptr, 0, nullptr);
}

int hexValue(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

void fillConnection(BleSimConnParam *param, const uint8_t *address) {
#if defined(CONFIG_BLUEDROID_ENABLED)
  param->connect.conn_id = kConnHandle;
  memcpy(param->connect.remote_bda, address, 6);
#else
  param->conn_handle = kConnHandle;
  memcpy(param->peer_ota_addr.val, address, 6);
  memcpy(param->peer_id_addr.val, address, 6);
#endif
}

void drainEvents() {
  static uint8_t event[kEventMax];
  size_t length = 0;
  while (s_initialized && sim_mbox_call(SIM_OP_BLE_POLL, nullptr, 0, event, sizeof(event), &length) == 1) {
    if (length && s_server) s_server->dispatchEvent(event, length);
  }
}

void pollTask(void *) {
  const TickType_t period = pdMS_TO_TICKS(2) ? pdMS_TO_TICKS(2) : 1;
  for (;;) {
    vTaskDelay(period);
    if (s_initialized && sim_mbox_take_pending(SIM_PENDING_BLE)) drainEvents();
  }
}

}  // namespace

// --- BLEUUID ---

BLEUUID::BLEUUID() : m_bits(0), m_set(false) {
  memset(m_bytes, 0, sizeof(m_bytes));
}

BLEUUID::BLEUUID(String uuid) {
  *this = fromString(uuid);
}

BLEUUID::BLEUUID(uint16_t uuid) {
  setShort(uuid, 16);
}

BLEUUID::BLEUUID(uint32_t uuid) {
  setShort(uuid, 32);
}

BLEUUID::BLEUUID(uint8_t *pData, size_t size, bool msbFirst) : BLEUUID() {
  if (size == 16) {
    for (size_t i = 0; i < 16; i++) m_bytes[i] = msbFirst ? pData[i] : pData[15 - i];
    m_bits = 128;
    m_set = true;
  } else if (size == 2 || size == 4) {
    uint32_t value = 0;
    for (size_t i = 0; i < size; i++) value = (value << 8) | pData[msbFirst ? i : size - 1 - i];
    setShort(value, size * 8);
  }
}

BLEUUID::BLEUUID(uint32_t first, uint16_t second, uint16_t third, uint64_t fourth) {
  m_bytes[0] = first >> 24;
  m_bytes[1] = first >> 16;
  m_bytes[2] = first >> 8;
  m_bytes[3] = first;
  m_bytes[4] = second >> 8;
  m_bytes[5] = second;
  m_bytes[6] = third >> 8;
  m_bytes[7] = third;
  for (int i = 0; i < 8; i++) m_bytes[8 + i] = fourth >> (8 * (7 - i));
  m_bits = 128;
  m_set = true;
}

void BLEUUID::setShort(uint32_t value, uint8_t bits) {
  memcpy(m_bytes, kBaseUuid, sizeof(m_bytes));
  m_bytes[0] = value >> 24;
  m_bytes[1] = value >> 16;
  m_bytes[2] = value >> 8;
  m_bytes[3] = value;
  m_bits = bits;
  m_set = true;
}

BLEUUID BLEUUID::fromString(String uuid) {
  uuid.trim();
  if (uuid.startsWith("0x") || uuid.startsWith("0X")) uuid = uuid.substring(2);
  uint8_t digits[33];
  size_t count = 0;
  for (size_t i = 0; i < uuid.length(); i++) {
    if (uuid[i] == '-') continue;
    int value = hexValue(uuid[i]);
    if (value < 0 || count >= 32) return BLEUUID();
    digits[count++] = value;
  }
  BLEUUID result;
  if (count == 4 || count == 8) {
    uint32_t value = 0;
    for (size_t i = 0; i < count; i++) value = (value << 4) | digits[i];
    result.setShort(value, count * 4);
  } else if (count == 32) {
    for (size_t i = 0; i < 16; i++) result.m_bytes[i] = (digits[2 * i] << 4) | digits[2 * i + 1];
    result.m_bits = 128;
    result.m_set = true;
  }
  return result;
}

uint8_t BLEUUID::bitSize() const {
  return m_bits;
}

bool BLEUUID::equals(const BLEUUID &uuid) const {
  return m_set && uuid.m_set && memcmp(m_bytes, uuid.m_bytes, sizeof(m_bytes)) == 0;
}

BLEUUID BLEUUID::to128() const {
  BLEUUID copy = *this;
  if (copy.m_set) copy.m_bits = 128;
  return copy;
}

BLEUUID BLEUUID::to16() const {
  BLEUUID copy = *this;
  if (m_set && memcmp(m_bytes + 4, kBaseUuid + 4, 12) == 0 && m_bytes[0] == 0 && m_bytes[1] == 0) copy.m_bits = 16;
  return copy;
}

String BLEUUID::toString() const {
  if (!m_set) return "<NULL>";
  char text[37];
  if (m_bits == 16 || m_bits == 32) {
    snprintf(text, sizeof(text), "%02x%02x%02x%02x-0000-1000-8000-00805f9b34fb", m_bytes[0], m_bytes[1], m_bytes[2], m_bytes[3]);
  } else {
    snprintf(
      text, sizeof(text), "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x", m_bytes[0], m_bytes[1], m_bytes[2], m_bytes[3], m_bytes[4],
      m_bytes[5], m_bytes[6], m_bytes[7], m_bytes[8], m_bytes[9], m_bytes[10], m_bytes[11], m_bytes[12], m_bytes[13], m_bytes[14], m_bytes[15]
    );
  }
  return String(text);
}

bool BLEUUID::operator==(const BLEUUID &rhs) const {
  return equals(rhs);
}

bool BLEUUID::operator!=(const BLEUUID &rhs) const {
  return !equals(rhs);
}

// --- BLEAddress ---

BLEAddress::BLEAddress() : m_type(0) {
  memset(m_address, 0, sizeof(m_address));
}

BLEAddress::BLEAddress(uint8_t address[6], uint8_t type) : m_type(type) {
  memcpy(m_address, address, sizeof(m_address));
}

BLEAddress::BLEAddress(const String &stringAddress, uint8_t type) : BLEAddress() {
  m_type = type;
  size_t index = 0;
  int high = -1;
  for (size_t i = 0; i < stringAddress.length() && index < 6; i++) {
    int value = hexValue(stringAddress[i]);
    if (value < 0) continue;
    if (high < 0) {
      high = value;
    } else {
      m_address[index++] = (high << 4) | value;
      high = -1;
    }
  }
}

bool BLEAddress::equals(const BLEAddress &other) const {
  return memcmp(m_address, other.m_address, sizeof(m_address)) == 0;
}

bool BLEAddress::operator==(const BLEAddress &other) const {
  return equals(other);
}

bool BLEAddress::operator!=(const BLEAddress &other) const {
  return !equals(other);
}

uint8_t *BLEAddress::getNative() {
  return m_address;
}

uint8_t BLEAddress::getType() const {
  return m_type;
}

String BLEAddress::toString() const {
  char text[18];
  snprintf(text, sizeof(text), "%02x:%02x:%02x:%02x:%02x:%02x", m_address[0], m_address[1], m_address[2], m_address[3], m_address[4], m_address[5]);
  return String(text);
}

// --- descriptors ---

BLEDescriptor::BLEDescriptor(const char *uuid, uint16_t max_len) : BLEDescriptor(BLEUUID(String(uuid)), max_len) {}

BLEDescriptor::BLEDescriptor(BLEUUID uuid, uint16_t max_len)
  : m_uuid(uuid),
    m_value((uint8_t *)calloc(max_len ? max_len : 1, 1)),
    m_length(0),
    m_capacity(max_len),
    m_permissions(ESP_GATT_PERM_READ | ESP_GATT_PERM_WRITE),
    m_callbacks(nullptr),
    m_characteristic(nullptr) {}

BLEDescriptor::~BLEDescriptor() {
  free(m_value);
}

BLEUUID BLEDescriptor::getUUID() const {
  return m_uuid;
}

uint8_t *BLEDescriptor::getValue() const {
  return m_value;
}

size_t BLEDescriptor::getLength() const {
  return m_length;
}

void BLEDescriptor::setValue(const uint8_t *data, size_t size) {
  m_length = size < m_capacity ? size : m_capacity;
  if (m_length) memcpy(m_value, data, m_length);
}

void BLEDescriptor::setValue(const String &value) {
  setValue((const uint8_t *)value.c_str(), value.length());
}

void BLEDescriptor::setAccessPermissions(uint16_t perm) {
  m_permissions = perm;
}

void BLEDescriptor::setCallbacks(BLEDescriptorCallbacks *pCallbacks) {
  m_callbacks = pCallbacks;
}

BLECharacteristic *BLEDescriptor::getCharacteristic() const {
  return m_characteristic;
}

uint16_t BLEDescriptor::getHandle() const {
  return 0;
}

BLE2902::BLE2902() : BLEDescriptor(BLEUUID((uint16_t)0x2902)) {
  const uint8_t off[2] = {0, 0};
  setValue(off, sizeof(off));
}

bool BLE2902::getNotifications() {
  return getLength() >= 1 && (getValue()[0] & kSubNotify);
}

bool BLE2902::getIndications() {
  return getLength() >= 1 && (getValue()[0] & kSubIndicate);
}

void BLE2902::setNotifications(bool flag) {
  uint8_t value[2] = {(uint8_t)((getIndications() ? kSubIndicate : 0) | (flag ? kSubNotify : 0)), 0};
  setValue(value, sizeof(value));
}

void BLE2902::setIndications(bool flag) {
  uint8_t value[2] = {(uint8_t)((getNotifications() ? kSubNotify : 0) | (flag ? kSubIndicate : 0)), 0};
  setValue(value, sizeof(value));
}

BLE2901::BLE2901() : BLEDescriptor(BLEUUID((uint16_t)0x2901)) {}

void BLE2901::setDescription(const String &desc) {
  setValue(desc);
}

// --- characteristics ---

BLECharacteristic::BLECharacteristic(const char *uuid, uint32_t properties) : BLECharacteristic(BLEUUID(String(uuid)), properties) {}

BLECharacteristic::BLECharacteristic(BLEUUID uuid, uint32_t properties)
  : m_uuid(uuid), m_properties(properties), m_id(s_nextCharacteristicId++), m_subscribed(0), m_callbacks(nullptr), m_service(nullptr) {}

void BLECharacteristic::addDescriptor(BLEDescriptor *pDescriptor) {
  pDescriptor->m_characteristic = this;
  m_descriptors.push_back(pDescriptor);
}

BLEDescriptor *BLECharacteristic::getDescriptorByUUID(const char *descriptorUUID) const {
  return getDescriptorByUUID(BLEUUID(String(descriptorUUID)));
}

BLEDescriptor *BLECharacteristic::getDescriptorByUUID(BLEUUID descriptorUUID) const {
  for (BLEDescriptor *descriptor : m_descriptors) {
    if (descriptor->getUUID().equals(descriptorUUID)) return descriptor;
  }
  return nullptr;
}

BLEUUID BLECharacteristic::getUUID() const {
  return m_uuid;
}

String BLECharacteristic::getValue() const {
  return m_value;
}

uint8_t *BLECharacteristic::getData() {
  return (uint8_t *)m_value.c_str();
}

size_t BLECharacteristic::getLength() const {
  return m_value.length();
}

uint16_t BLECharacteristic::getHandle() const {
  return m_id;
}

uint16_t BLECharacteristic::getProperties() const {
  return m_properties;
}

void BLECharacteristic::setAccessPermissions(uint16_t) {}

void BLECharacteristic::setCallbacks(BLECharacteristicCallbacks *pCallbacks) {
  m_callbacks = pCallbacks;
}

void BLECharacteristic::setValue(const uint8_t *data, size_t size) {
  if (size > kValueMax) size = kValueMax;
  m_value = "";
  if (size) m_value.concat((const char *)data, size);
  sendValue();
}

void BLECharacteristic::setValue(const String &value) {
  setValue((const uint8_t *)value.c_str(), value.length());
}

void BLECharacteristic::setValue(uint16_t data16) {
  setValue((const uint8_t *)&data16, sizeof(data16));
}

void BLECharacteristic::setValue(uint32_t data32) {
  setValue((const uint8_t *)&data32, sizeof(data32));
}

void BLECharacteristic::setValue(int data32) {
  setValue((const uint8_t *)&data32, sizeof(data32));
}

void BLECharacteristic::setValue(float data32) {
  setValue((const uint8_t *)&data32, sizeof(data32));
}

void BLECharacteristic::setValue(double data64) {
  setValue((const uint8_t *)&data64, sizeof(data64));
}

void BLECharacteristic::sendValue() {
  uint8_t tx[2 + kValueMax];
  size_t length = m_value.length() < kValueMax ? m_value.length() : kValueMax;
  tx[0] = m_id & 0xff;
  tx[1] = m_id >> 8;
  memcpy(tx + 2, m_value.c_str(), length);
  call(SIM_OP_BLE_VALUE, tx, 2 + length);
}

void BLECharacteristic::notify(bool is_notification) {
  const uint8_t tx[3] = {(uint8_t)(m_id & 0xff), (uint8_t)(m_id >> 8), (uint8_t)(is_notification ? 0 : 1)};
  int32_t status = call(SIM_OP_BLE_NOTIFY, tx, sizeof(tx));
  if (status == SIM_MBOX_NO_SIM || !m_callbacks) return;
  BLEServer *server = m_service ? m_service->getServer() : nullptr;
  BLECharacteristicCallbacks::Status result;
  if (status == 0) {
    m_callbacks->onNotify(this);
    result = is_notification ? BLECharacteristicCallbacks::SUCCESS_NOTIFY : BLECharacteristicCallbacks::SUCCESS_INDICATE;
  } else if (server && server->getConnectedCount()) {
    result = is_notification ? BLECharacteristicCallbacks::ERROR_NOTIFY_DISABLED : BLECharacteristicCallbacks::ERROR_INDICATE_DISABLED;
  } else {
    result = BLECharacteristicCallbacks::ERROR_NO_CLIENT;
  }
  m_callbacks->onStatus(this, result, 0);
}

void BLECharacteristic::indicate() {
  notify(false);
}

void BLECharacteristic::applySubscription(uint8_t flags) {
  m_subscribed = flags;
  BLEDescriptor *config = getDescriptorByUUID(BLEUUID((uint16_t)0x2902));
  if (!config) return;
  const uint8_t value[2] = {flags, 0};
  config->setValue(value, sizeof(value));
}

size_t BLECharacteristic::pack(uint8_t *buffer) const {
  size_t n = 0;
  size_t valueLength = m_value.length() < kValueMax ? m_value.length() : kValueMax;
  buffer[n++] = m_id & 0xff;
  buffer[n++] = m_id >> 8;
  memcpy(buffer + n, m_uuid.bytes(), 16);
  n += 16;
  buffer[n++] = m_properties & 0xff;
  buffer[n++] = valueLength & 0xff;
  buffer[n++] = valueLength >> 8;
  memcpy(buffer + n, m_value.c_str(), valueLength);
  n += valueLength;
  size_t countAt = n++;
  uint8_t count = 0;
  for (BLEDescriptor *descriptor : m_descriptors) {
    size_t length = descriptor->getLength() < kDescriptorMax ? descriptor->getLength() : kDescriptorMax;
    if (n + 17 + length > kTxMax) break;
    memcpy(buffer + n, descriptor->getUUID().bytes(), 16);
    buffer[n + 16] = length;
    memcpy(buffer + n + 17, descriptor->getValue(), length);
    n += 17 + length;
    count++;
  }
  buffer[countAt] = count;
  return n;
}

// --- services ---

BLEService::BLEService(BLEUUID uuid) : m_uuid(uuid), m_server(nullptr), m_started(false) {}

void BLEService::addCharacteristic(BLECharacteristic *pCharacteristic) {
  pCharacteristic->m_service = this;
  m_characteristics.push_back(pCharacteristic);
}

BLECharacteristic *BLEService::createCharacteristic(const char *uuid, uint32_t properties) {
  return createCharacteristic(BLEUUID(String(uuid)), properties);
}

BLECharacteristic *BLEService::createCharacteristic(BLEUUID uuid, uint32_t properties) {
  BLECharacteristic *characteristic = new BLECharacteristic(uuid, properties);
  addCharacteristic(characteristic);
  return characteristic;
}

BLECharacteristic *BLEService::getCharacteristic(const char *uuid) {
  return getCharacteristic(BLEUUID(String(uuid)));
}

BLECharacteristic *BLEService::getCharacteristic(BLEUUID uuid) {
  for (BLECharacteristic *characteristic : m_characteristics) {
    if (characteristic->getUUID().equals(uuid)) return characteristic;
  }
  return nullptr;
}

BLEUUID BLEService::getUUID() {
  return m_uuid;
}

BLEServer *BLEService::getServer() {
  return m_server;
}

uint16_t BLEService::getHandle() {
  return 0;
}

bool BLEService::start() {
  m_started = true;
  if (m_server) m_server->uploadGatt();
  return true;
}

void BLEService::stop() {
  m_started = false;
  if (m_server) m_server->uploadGatt();
}

// --- server ---

BLEServer::BLEServer()
  : m_callbacks(nullptr), m_connectedCount(0), m_connId(0), m_peerMtu(kDefaultMtu), m_started(false), m_advertiseOnDisconnect(false) {
  memset(m_peerAddress, 0, sizeof(m_peerAddress));
}

uint32_t BLEServer::getConnectedCount() {
  return m_connectedCount;
}

BLEService *BLEServer::createService(const char *uuid) {
  return createService(BLEUUID(String(uuid)));
}

BLEService *BLEServer::createService(BLEUUID uuid, uint32_t, uint8_t) {
  BLEService *service = new BLEService(uuid);
  service->m_server = this;
  m_services.push_back(service);
  return service;
}

BLEAdvertising *BLEServer::getAdvertising() {
  return BLEDevice::getAdvertising();
}

void BLEServer::setCallbacks(BLEServerCallbacks *pCallbacks) {
  m_callbacks = pCallbacks;
}

void BLEServer::startAdvertising() {
  BLEDevice::startAdvertising();
}

void BLEServer::removeService(BLEService *service) {
  for (size_t i = 0; i < m_services.size(); i++) {
    if (m_services[i] != service) continue;
    m_services.erase(m_services.begin() + i);
    uploadGatt();
    return;
  }
}

BLEService *BLEServer::getServiceByUUID(const char *uuid) {
  return getServiceByUUID(BLEUUID(String(uuid)));
}

BLEService *BLEServer::getServiceByUUID(BLEUUID uuid) {
  for (BLEService *service : m_services) {
    if (service->getUUID().equals(uuid)) return service;
  }
  return nullptr;
}

void BLEServer::start() {
  m_started = true;
  uploadGatt();
}

bool BLEServer::isStarted() {
  return m_started;
}

void BLEServer::advertiseOnDisconnect(bool enable) {
  m_advertiseOnDisconnect = enable;
}

int BLEServer::disconnect(uint16_t) {
  call(SIM_OP_BLE_DISCONNECT, nullptr, 0);
  return 0;
}

uint16_t BLEServer::getConnId() {
  return m_connId;
}

uint16_t BLEServer::getPeerMTU(uint16_t) {
  return m_peerMtu;
}

BLECharacteristic *BLEServer::findCharacteristic(uint16_t id) {
  for (BLEService *service : m_services) {
    for (BLECharacteristic *characteristic : service->m_characteristics) {
      if (characteristic->m_id == id) return characteristic;
    }
  }
  return nullptr;
}

void BLEServer::uploadGatt() {
  // Callbacks run on the poll task and the sketch on its own, and an upload is several calls that must not interleave.
  static SemaphoreHandle_t lock = xSemaphoreCreateRecursiveMutex();
  static uint8_t buffer[kTxMax];
  xSemaphoreTakeRecursive(lock, portMAX_DELAY);
  call(SIM_OP_BLE_GATT_CLEAR, nullptr, 0);
  for (BLEService *service : m_services) {
    if (!service->m_started) continue;
    call(SIM_OP_BLE_GATT_SERVICE, service->m_uuid.bytes(), 16);
    for (BLECharacteristic *characteristic : service->m_characteristics) call(SIM_OP_BLE_GATT_CHAR, buffer, characteristic->pack(buffer));
  }
  xSemaphoreGiveRecursive(lock);
}

void BLEServer::dispatchEvent(const uint8_t *event, size_t length) {
  switch (event[0]) {
    case kEventConnected: handleConnected(event, length); break;
    case kEventDisconnected: handleDisconnected(); break;
    case kEventWrite: handleWrite(event, length); break;
    case kEventSubscribe: handleSubscribe(event, length); break;
    case kEventRead: handleRead(event, length); break;
  }
}

void BLEServer::handleConnected(const uint8_t *event, size_t length) {
  if (length < 9) return;
  memcpy(m_peerAddress, event + 1, 6);
  m_peerMtu = event[7] | (event[8] << 8);
  m_connectedCount = 1;
  m_connId = kConnHandle;
  if (!m_callbacks) return;
  BleSimConnParam param;
  memset(&param, 0, sizeof(param));
  fillConnection(&param, m_peerAddress);
  m_callbacks->onConnect(this);
  m_callbacks->onConnect(this, &param);
  if (m_peerMtu <= kDefaultMtu) return;
#if defined(CONFIG_BLUEDROID_ENABLED)
  param.mtu.conn_id = kConnHandle;
  param.mtu.mtu = m_peerMtu;
  m_callbacks->onMtuChanged(this, &param);
#else
  m_callbacks->onMtuChanged(this, &param, m_peerMtu);
#endif
}

void BLEServer::handleDisconnected() {
  m_connectedCount = 0;
  m_peerMtu = kDefaultMtu;
  for (BLEService *service : m_services) {
    for (BLECharacteristic *characteristic : service->m_characteristics) characteristic->applySubscription(0);
  }
  if (m_callbacks) {
    BleSimConnParam param;
    memset(&param, 0, sizeof(param));
#if defined(CONFIG_BLUEDROID_ENABLED)
    param.disconnect.conn_id = kConnHandle;
    memcpy(param.disconnect.remote_bda, m_peerAddress, 6);
#else
    fillConnection(&param, m_peerAddress);
#endif
    m_callbacks->onDisconnect(this);
    m_callbacks->onDisconnect(this, &param);
  }
  if (m_advertiseOnDisconnect) BLEDevice::startAdvertising();
}

void BLEServer::handleWrite(const uint8_t *event, size_t length) {
  if (length < 3) return;
  BLECharacteristic *characteristic = findCharacteristic(event[1] | (event[2] << 8));
  if (!characteristic) return;
  size_t size = length - 3;
  characteristic->m_value = "";
  if (size) characteristic->m_value.concat((const char *)event + 3, size);
  if (!characteristic->m_callbacks) return;
  BleSimConnParam param;
  memset(&param, 0, sizeof(param));
#if defined(CONFIG_BLUEDROID_ENABLED)
  param.write.conn_id = kConnHandle;
  param.write.handle = characteristic->m_id;
  param.write.len = size;
  param.write.value = (uint8_t *)characteristic->m_value.c_str();
  memcpy(param.write.bda, m_peerAddress, 6);
#else
  fillConnection(&param, m_peerAddress);
#endif
  characteristic->m_callbacks->onWrite(characteristic);
  characteristic->m_callbacks->onWrite(characteristic, &param);
}

void BLEServer::handleSubscribe(const uint8_t *event, size_t length) {
  if (length < 4) return;
  BLECharacteristic *characteristic = findCharacteristic(event[1] | (event[2] << 8));
  if (!characteristic) return;
  characteristic->applySubscription(event[3]);
#if defined(CONFIG_NIMBLE_ENABLED)
  if (characteristic->m_callbacks) {
    BleSimConnParam param;
    memset(&param, 0, sizeof(param));
    fillConnection(&param, m_peerAddress);
    characteristic->m_callbacks->onSubscribe(characteristic, &param, event[3]);
  }
#endif
}

void BLEServer::handleRead(const uint8_t *event, size_t length) {
  if (length < 3) return;
  BLECharacteristic *characteristic = findCharacteristic(event[1] | (event[2] << 8));
  if (!characteristic || !characteristic->m_callbacks) return;
  BleSimConnParam param;
  memset(&param, 0, sizeof(param));
  fillConnection(&param, m_peerAddress);
  characteristic->m_callbacks->onRead(characteristic);
  characteristic->m_callbacks->onRead(characteristic, &param);
}

// --- advertising ---

BLEAdvertising::BLEAdvertising() : m_advertising(false) {}

void BLEAdvertising::addServiceUUID(BLEUUID serviceUUID) {
  m_uuids.push_back(serviceUUID);
}

void BLEAdvertising::addServiceUUID(const char *serviceUUID) {
  addServiceUUID(BLEUUID(String(serviceUUID)));
}

bool BLEAdvertising::removeServiceUUID(BLEUUID serviceUUID) {
  for (size_t i = 0; i < m_uuids.size(); i++) {
    if (!m_uuids[i].equals(serviceUUID)) continue;
    m_uuids.erase(m_uuids.begin() + i);
    return true;
  }
  return false;
}

bool BLEAdvertising::removeServiceUUID(const char *serviceUUID) {
  return removeServiceUUID(BLEUUID(String(serviceUUID)));
}

bool BLEAdvertising::start(uint32_t, void (*)(BLEAdvertising *)) {
  if (s_server) s_server->uploadGatt();
  uint8_t tx[2 + 16 * kAdvUuidMax];
  size_t count = m_uuids.size() < kAdvUuidMax ? m_uuids.size() : kAdvUuidMax;
  tx[0] = 1;
  tx[1] = count;
  for (size_t i = 0; i < count; i++) memcpy(tx + 2 + 16 * i, m_uuids[i].bytes(), 16);
  call(SIM_OP_BLE_ADV, tx, 2 + 16 * count);
  m_advertising = true;
  return true;
}

bool BLEAdvertising::stop() {
  const uint8_t tx[1] = {0};
  call(SIM_OP_BLE_ADV, tx, sizeof(tx));
  m_advertising = false;
  return true;
}

void BLEAdvertising::reset() {
  m_uuids.clear();
}

void BLEAdvertising::setScanResponse(bool) {}

void BLEAdvertising::setMinPreferred(uint16_t) {}

void BLEAdvertising::setMaxPreferred(uint16_t) {}

void BLEAdvertising::setMinInterval(uint16_t) {}

void BLEAdvertising::setMaxInterval(uint16_t) {}

void BLEAdvertising::setAppearance(uint16_t) {}

bool BLEAdvertising::isAdvertising() {
  return m_advertising;
}

// --- device ---

bool BLEDevice::init(String deviceName) {
  if (s_initialized) return true;
  uint8_t tx[1 + kNameMax];
  size_t length = deviceName.length() < kNameMax ? deviceName.length() : kNameMax;
  tx[0] = 1;
  memcpy(tx + 1, deviceName.c_str(), length);
  call(SIM_OP_BLE_INIT, tx, 1 + length);
  s_name = deviceName;
  s_localMtu = kDefaultMtu;
  s_initialized = true;
  if (!s_taskStarted) {
    s_taskStarted = true;
    xTaskCreate(pollTask, "ble_sim", 8192, nullptr, 4, nullptr);
  }
  return true;
}

void BLEDevice::deinit(bool) {
  if (!s_initialized) return;
  const uint8_t tx[1] = {0};
  s_initialized = false;
  call(SIM_OP_BLE_INIT, tx, sizeof(tx));
  s_server = nullptr;
  if (s_advertising) s_advertising->reset();
}

BLEServer *BLEDevice::createServer() {
  if (!s_server) s_server = new BLEServer();
  return s_server;
}

BLEServer *BLEDevice::getServer() {
  return s_server;
}

BLEAdvertising *BLEDevice::getAdvertising() {
  if (!s_advertising) s_advertising = new BLEAdvertising();
  return s_advertising;
}

void BLEDevice::startAdvertising() {
  getAdvertising()->start();
}

void BLEDevice::stopAdvertising() {
  getAdvertising()->stop();
}

BLEAddress BLEDevice::getAddress() {
  uint8_t mac[6] = {0};
  size_t length = 0;
  if (sim_mbox_call(SIM_OP_MAC, nullptr, 0, mac, sizeof(mac), &length) == 0 && length == sizeof(mac)) mac[5] += 2;
  return BLEAddress(mac);
}

esp_err_t BLEDevice::setMTU(uint16_t mtu) {
  s_localMtu = mtu;
  const uint8_t tx[2] = {(uint8_t)(mtu & 0xff), (uint8_t)(mtu >> 8)};
  call(SIM_OP_BLE_MTU, tx, sizeof(tx));
  return ESP_OK;
}

uint16_t BLEDevice::getMTU() {
  return s_localMtu;
}

bool BLEDevice::getInitialized() {
  return s_initialized;
}

String BLEDevice::getDeviceName() {
  return s_name;
}

void BLEDevice::setPower(esp_power_level_t, esp_ble_power_type_t) {}

int BLEDevice::getPower(esp_ble_power_type_t) {
  return 0;
}
