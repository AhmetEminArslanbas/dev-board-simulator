// Simulated Bluetooth Classic serial: bytes written by the sketch are collected and sent to the simulator in batches
// (SIM_OP_BT_SEND), a poll task delivers links and received bytes (SIM_OP_BT_POLL) to the receive buffer and callbacks.
#include "BluetoothSerial.h"

#include <string.h>

#include "sim_mbox.h"

namespace {

constexpr size_t kRxSize = 2048;
constexpr size_t kTxSize = 2048;
constexpr size_t kSendChunk = 512;
constexpr size_t kEventMax = 1 + 339 + 8;
constexpr uint8_t kEventLinked = 1;
constexpr uint8_t kEventUnlinked = 2;
constexpr uint8_t kEventData = 3;
constexpr uint8_t kTargetName = 0;
constexpr uint8_t kTargetAddress = 1;
constexpr int kConnectTimeoutMs = 10000;
constexpr int kDisconnectTimeoutMs = 2000;
constexpr uint32_t kHandle = 1;

struct BtState {
  volatile bool begun;
  volatile bool master;
  volatile bool connected;
  volatile bool txBusy;
  bool taskStarted;
  int timeoutMs;
  uint8_t lastKind;
  uint8_t lastTarget[40];
  size_t lastTargetLen;
  uint8_t rx[kRxSize];
  size_t rxHead;
  size_t rxCount;
  uint8_t tx[kTxSize];
  size_t txCount;
  esp_spp_cb_t callback;
  BluetoothSerialDataCb dataCb;
};

BtState s;
String s_name = "ESP32";
portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;

bool callOk(int32_t status) {
  return status == 0 || status == SIM_MBOX_NO_SIM;
}

void fireCallback(esp_spp_cb_event_t event, esp_spp_cb_param_t *param) {
  esp_spp_cb_t cb = s.callback;
  if (cb) cb(event, param);
}

void pushRx(const uint8_t *data, size_t len) {
  portENTER_CRITICAL(&s_lock);
  for (size_t i = 0; i < len && s.rxCount < kRxSize; i++) s.rx[(s.rxHead + s.rxCount++) % kRxSize] = data[i];
  portEXIT_CRITICAL(&s_lock);
}

void handleLinked(const uint8_t *ev, size_t len) {
  if (len < 8) return;
  s.connected = true;
  esp_spp_cb_param_t param;
  memset(&param, 0, sizeof(param));
  if (ev[1]) {
    param.open.status = ESP_SPP_SUCCESS;
    param.open.handle = kHandle;
    memcpy(param.open.rem_bda, ev + 2, 6);
    fireCallback(ESP_SPP_OPEN_EVT, &param);
  } else {
    param.srv_open.status = ESP_SPP_SUCCESS;
    param.srv_open.handle = kHandle;
    memcpy(param.srv_open.rem_bda, ev + 2, 6);
    fireCallback(ESP_SPP_SRV_OPEN_EVT, &param);
  }
}

void handleUnlinked() {
  s.connected = false;
  esp_spp_cb_param_t param;
  memset(&param, 0, sizeof(param));
  param.close.status = ESP_SPP_SUCCESS;
  param.close.handle = kHandle;
  param.close.async = true;
  fireCallback(ESP_SPP_CLOSE_EVT, &param);
}

void handleData(const uint8_t *data, size_t len) {
  BluetoothSerialDataCb dataCb = s.dataCb;
  if (dataCb) dataCb(data, len);
  else pushRx(data, len);
  esp_spp_cb_param_t param;
  memset(&param, 0, sizeof(param));
  param.data_ind.status = ESP_SPP_SUCCESS;
  param.data_ind.handle = kHandle;
  param.data_ind.len = (uint16_t)len;
  param.data_ind.data = (uint8_t *)data;
  fireCallback(ESP_SPP_DATA_IND_EVT, &param);
}

void drainEvents() {
  static uint8_t ev[kEventMax];
  size_t len = 0;
  while (s.begun && sim_mbox_call(SIM_OP_BT_POLL, nullptr, 0, ev, sizeof(ev), &len) == 1) {
    if (!len) continue;
    if (ev[0] == kEventLinked) handleLinked(ev, len);
    else if (ev[0] == kEventUnlinked) handleUnlinked();
    else if (ev[0] == kEventData && len > 1) handleData(ev + 1, len - 1);
  }
}

// Only this task talks to SIM_OP_BT_SEND, so the chunks of one stream cannot overtake each other.
void flushTx() {
  static uint8_t chunk[kSendChunk];
  for (;;) {
    portENTER_CRITICAL(&s_lock);
    size_t n = s.txCount < kSendChunk ? s.txCount : kSendChunk;
    memcpy(chunk, s.tx, n);
    memmove(s.tx, s.tx + n, s.txCount - n);
    s.txCount -= n;
    s.txBusy = n > 0;
    portEXIT_CRITICAL(&s_lock);
    if (!n) return;
    sim_mbox_call(SIM_OP_BT_SEND, chunk, n, nullptr, 0, nullptr);
    s.txBusy = false;
  }
}

void pollTask(void *) {
  const TickType_t period = pdMS_TO_TICKS(2) ? pdMS_TO_TICKS(2) : 1;
  for (;;) {
    vTaskDelay(period);
    if (!s.begun) continue;
    flushTx();
    if (sim_mbox_take_pending(SIM_PENDING_BT)) drainEvents();
  }
}

void resetBuffers() {
  portENTER_CRITICAL(&s_lock);
  s.rxHead = s.rxCount = s.txCount = 0;
  portEXIT_CRITICAL(&s_lock);
}

bool waitFor(bool wantConnected, int timeoutMs) {
  for (int waited = 0; s.connected != wantConnected && waited < timeoutMs; waited += 5) delay(5);
  return s.connected == wantConnected;
}

}  // namespace

bool BluetoothSerial::begin(String localName, bool isMaster, bool) {
  if (localName.length()) s_name = localName;
  if (s.begun) return true;
  uint8_t tx[2 + 64];
  size_t nameLen = s_name.length() < 64 ? s_name.length() : 64;
  tx[0] = 1;
  tx[1] = isMaster ? 1 : 0;
  memcpy(tx + 2, s_name.c_str(), nameLen);
  if (!callOk(sim_mbox_call(SIM_OP_BT_INIT, tx, 2 + nameLen, nullptr, 0, nullptr))) return false;
  resetBuffers();
  s.connected = false;
  s.master = isMaster;
  s.begun = true;
  if (!s.taskStarted) {
    s.taskStarted = true;
    xTaskCreate(pollTask, "bt_sim", 6144, nullptr, 4, nullptr);
  }
  return true;
}

void BluetoothSerial::end() {
  if (!s.begun) return;
  uint8_t tx[1] = {0};
  s.begun = false;
  s.connected = false;
  sim_mbox_call(SIM_OP_BT_INIT, tx, sizeof(tx), nullptr, 0, nullptr);
  resetBuffers();
}

int BluetoothSerial::available(void) {
  return (int)s.rxCount;
}

int BluetoothSerial::peek(void) {
  for (int waited = 0; !s.rxCount && waited < s.timeoutMs; waited++) delay(1);
  int value = -1;
  portENTER_CRITICAL(&s_lock);
  if (s.rxCount) value = s.rx[s.rxHead];
  portEXIT_CRITICAL(&s_lock);
  return value;
}

int BluetoothSerial::read(void) {
  for (int waited = 0; !s.rxCount && waited < s.timeoutMs; waited++) delay(1);
  int value = -1;
  portENTER_CRITICAL(&s_lock);
  if (s.rxCount) {
    value = s.rx[s.rxHead];
    s.rxHead = (s.rxHead + 1) % kRxSize;
    s.rxCount--;
  }
  portEXIT_CRITICAL(&s_lock);
  return value;
}

void BluetoothSerial::setTimeout(int timeoutMS) {
  Stream::setTimeout(timeoutMS);
  s.timeoutMs = timeoutMS;
}

bool BluetoothSerial::hasClient(void) {
  return s.connected;
}

size_t BluetoothSerial::write(uint8_t c) {
  return write(&c, 1);
}

size_t BluetoothSerial::write(const uint8_t *buffer, size_t size) {
  size_t done = 0;
  while (done < size && s.connected) {
    portENTER_CRITICAL(&s_lock);
    size_t n = size - done < kTxSize - s.txCount ? size - done : kTxSize - s.txCount;
    memcpy(s.tx + s.txCount, buffer + done, n);
    s.txCount += n;
    portEXIT_CRITICAL(&s_lock);
    done += n;
    if (!n) delay(1);
  }
  return done;
}

void BluetoothSerial::flush() {
  while (s.connected && (s.txCount || s.txBusy)) delay(1);
}

void BluetoothSerial::onData(BluetoothSerialDataCb cb) {
  s.dataCb = cb;
}

esp_err_t BluetoothSerial::register_callback(esp_spp_cb_t callback) {
  s.callback = callback;
  return ESP_OK;
}

bool BluetoothSerial::setPin(const char *pin, uint8_t pin_code_len) {
  if (!pin || !pin_code_len || pin_code_len > 16) return false;
  return callOk(sim_mbox_call(SIM_OP_BT_PIN, pin, pin_code_len, nullptr, 0, nullptr));
}

bool BluetoothSerial::connectTo(uint8_t kind, const uint8_t *target, size_t length) {
  uint8_t tx[1 + 40];
  if (length > 40) length = 40;
  if (s.connected) disconnect();
  s.lastKind = kind;
  s.lastTargetLen = length;
  memcpy(s.lastTarget, target, length);
  tx[0] = kind;
  memcpy(tx + 1, target, length);
  if (!callOk(sim_mbox_call(SIM_OP_BT_CONNECT, tx, 1 + length, nullptr, 0, nullptr))) return false;
  if (waitFor(true, kConnectTimeoutMs)) return true;
  sim_mbox_call(SIM_OP_BT_DISCONNECT, nullptr, 0, nullptr, 0, nullptr);
  return false;
}

bool BluetoothSerial::connect(String remoteName) {
  if (!remoteName.length()) return false;
  return connectTo(kTargetName, (const uint8_t *)remoteName.c_str(), remoteName.length());
}

bool BluetoothSerial::connect(uint8_t remoteAddress[], int, esp_spp_sec_t, esp_spp_role_t) {
  return connectTo(kTargetAddress, remoteAddress, ESP_BD_ADDR_LEN);
}

bool BluetoothSerial::connect() {
  if (!s.lastTargetLen) return false;
  uint8_t target[40];
  memcpy(target, s.lastTarget, s.lastTargetLen);
  return connectTo(s.lastKind, target, s.lastTargetLen);
}

bool BluetoothSerial::connected(int timeout) {
  return waitFor(true, timeout);
}

bool BluetoothSerial::isClosed() {
  return !s.connected;
}

bool BluetoothSerial::isReady(bool checkMaster, int) {
  return s.begun && (!checkMaster || s.master);
}

bool BluetoothSerial::disconnect() {
  if (!s.connected) return false;
  flush();
  sim_mbox_call(SIM_OP_BT_DISCONNECT, nullptr, 0, nullptr, 0, nullptr);
  return waitFor(false, kDisconnectTimeoutMs);
}

void BluetoothSerial::getBtAddress(uint8_t *mac) {
  size_t len = 0;
  memset(mac, 0, ESP_BD_ADDR_LEN);
  if (sim_mbox_call(SIM_OP_MAC, nullptr, 0, mac, ESP_BD_ADDR_LEN, &len) == 0 && len == ESP_BD_ADDR_LEN) mac[5] += 2;
}

BTAddress BluetoothSerial::getBtAddressObject() {
  uint8_t mac[ESP_BD_ADDR_LEN];
  getBtAddress(mac);
  return BTAddress(mac);
}

String BluetoothSerial::getBtAddressString() {
  return getBtAddressObject().toString(true);
}
