// Simulated ESP-NOW: replaces the esp_now_* functions of the IDF. Frames travel through the simulator mailbox
// (sim_mbox.h) and the shared radio medium; a poll task delivers received frames and send results to the callbacks.
#include "WiFi.h"

#if SOC_WIFI_SUPPORTED || CONFIG_ESP_HOSTED_ENABLED

#include <string.h>

#include "WiFiSim.h"
#include "esp_err.h"
#include "esp_now.h"
#include "sim_mbox.h"

namespace {

constexpr uint8_t kEventReceived = 1;
constexpr uint8_t kEventSent = 2;
constexpr size_t kMaxEvent = 1 + 6 + 6 + 1 + 2 + ESP_NOW_MAX_IE_DATA_LEN;

struct EspNowState {
  bool inited;
  bool taskStarted;
  int channelSent;
  esp_now_recv_cb_t recvCb;
  esp_now_send_cb_t sendCb;
  esp_now_peer_info_t peers[ESP_NOW_MAX_TOTAL_PEER_NUM];
  uint8_t peerCount;
};

EspNowState s;
portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;

int findPeer(const uint8_t *addr) {
  for (int i = 0; i < s.peerCount; i++) {
    if (memcmp(s.peers[i].peer_addr, addr, 6) == 0) return i;
  }
  return -1;
}

int peerChannel(const esp_now_peer_info_t &peer) {
  return peer.channel ? peer.channel : wifisim::radioChannel();
}

void announce(bool enabled) {
  uint8_t tx[2] = {(uint8_t)(enabled ? 1 : 0), (uint8_t)wifisim::radioChannel()};
  s.channelSent = tx[1];
  sim_mbox_call(SIM_OP_ESPNOW_INIT, tx, sizeof(tx), nullptr, 0, nullptr);
}

void handleReceived(const uint8_t *ev, size_t len) {
  if (len < 16) return;
  uint8_t src[6], dst[6];
  memcpy(src, ev + 1, 6);
  memcpy(dst, ev + 7, 6);
  uint16_t dataLen = ev[14] | (ev[15] << 8);
  if (16u + dataLen > len) return;
  wifi_pkt_rx_ctrl_t ctrl;
  memset(&ctrl, 0, sizeof(ctrl));
  ctrl.rssi = (int8_t)ev[13];
  ctrl.channel = wifisim::radioChannel();
  esp_now_recv_info_t info = {src, dst, &ctrl};
  esp_now_recv_cb_t cb = s.recvCb;
  if (cb && s.inited) cb(&info, ev + 16, dataLen);
}

void handleSent(const uint8_t *ev, size_t len) {
  if (len < 8) return;
  uint8_t dst[6], src[6];
  memcpy(dst, ev + 1, 6);
  wifisim::baseMac(src);
  wifi_tx_info_t info;
  memset(&info, 0, sizeof(info));
  info.des_addr = dst;
  info.src_addr = src;
  info.ifidx = WIFI_IF_STA;
  info.tx_status = ev[7] == 0 ? WIFI_SEND_SUCCESS : WIFI_SEND_FAIL;
  esp_now_send_cb_t cb = s.sendCb;
  if (cb && s.inited) cb(&info, ev[7] == 0 ? ESP_NOW_SEND_SUCCESS : ESP_NOW_SEND_FAIL);
}

void drainEvents() {
  static uint8_t ev[kMaxEvent];
  size_t len = 0;
  while (s.inited && sim_mbox_call(SIM_OP_ESPNOW_POLL, nullptr, 0, ev, sizeof(ev), &len) == 1) {
    if (len && ev[0] == kEventReceived) handleReceived(ev, len);
    else if (len && ev[0] == kEventSent) handleSent(ev, len);
  }
}

void pollTask(void *) {
  const TickType_t period = pdMS_TO_TICKS(1) ? pdMS_TO_TICKS(1) : 1;
  for (;;) {
    vTaskDelay(period);
    if (!s.inited) continue;
    if (wifisim::radioChannel() != s.channelSent) announce(true);
    if (sim_mbox_take_pending(SIM_PENDING_ESPNOW)) drainEvents();
  }
}

esp_err_t queueFrame(const uint8_t *addr, int channel, const uint8_t *data, size_t len) {
  uint8_t tx[7 + ESP_NOW_MAX_IE_DATA_LEN];
  memcpy(tx, addr, 6);
  tx[6] = (uint8_t)channel;
  memcpy(tx + 7, data, len);
  int32_t status = sim_mbox_call(SIM_OP_ESPNOW_SEND, tx, 7 + len, nullptr, 0, nullptr);
  return status == 0 || status == SIM_MBOX_NO_SIM ? ESP_OK : ESP_ERR_ESPNOW_INTERNAL;
}

}  // namespace

extern "C" {

// The real Wi-Fi driver is never started in the simulator; the core's ESP_NOW class calls
// esp_wifi_start() first, so the compiler links with -Wl,--wrap=esp_wifi_start (packages/compiler).
esp_err_t __wrap_esp_wifi_start(void) { return ESP_OK; }

esp_err_t esp_now_init(void) {
  if (s.inited) return ESP_OK;
  s.inited = true;
  s.peerCount = 0;
  announce(true);
  if (!s.taskStarted) {
    s.taskStarted = true;
    xTaskCreate(pollTask, "espnow_sim", 6144, nullptr, 4, nullptr);
  }
  return ESP_OK;
}

esp_err_t esp_now_deinit(void) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  s.inited = false;
  s.recvCb = nullptr;
  s.sendCb = nullptr;
  s.peerCount = 0;
  announce(false);
  return ESP_OK;
}

esp_err_t esp_now_get_version(uint32_t *version) {
  if (!version) return ESP_ERR_ESPNOW_ARG;
  *version = 1;
  return ESP_OK;
}

esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t cb) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  s.recvCb = cb;
  return ESP_OK;
}

esp_err_t esp_now_unregister_recv_cb(void) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  s.recvCb = nullptr;
  return ESP_OK;
}

esp_err_t esp_now_register_send_cb(esp_now_send_cb_t cb) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  s.sendCb = cb;
  return ESP_OK;
}

esp_err_t esp_now_unregister_send_cb(void) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  s.sendCb = nullptr;
  return ESP_OK;
}

esp_err_t esp_now_send(const uint8_t *peer_addr, const uint8_t *data, size_t len) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!data || len == 0 || len > ESP_NOW_MAX_IE_DATA_LEN) return ESP_ERR_ESPNOW_ARG;
  if (!peer_addr) {  // NULL sends to every registered peer
    if (!s.peerCount) return ESP_ERR_ESPNOW_NOT_FOUND;
    esp_err_t result = ESP_OK;
    for (int i = 0; i < s.peerCount; i++) {
      esp_err_t err = queueFrame(s.peers[i].peer_addr, peerChannel(s.peers[i]), data, len);
      if (err != ESP_OK) result = err;
    }
    return result;
  }
  portENTER_CRITICAL(&s_lock);
  int index = findPeer(peer_addr);
  esp_now_peer_info_t peer = index >= 0 ? s.peers[index] : esp_now_peer_info_t();
  portEXIT_CRITICAL(&s_lock);
  if (index < 0) return ESP_ERR_ESPNOW_NOT_FOUND;
  return queueFrame(peer_addr, peerChannel(peer), data, len);
}

esp_err_t esp_now_add_peer(const esp_now_peer_info_t *peer) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer || (peer->channel > 13)) return ESP_ERR_ESPNOW_ARG;
  esp_err_t result = ESP_OK;
  portENTER_CRITICAL(&s_lock);
  if (findPeer(peer->peer_addr) >= 0) result = ESP_ERR_ESPNOW_EXIST;
  else if (s.peerCount >= ESP_NOW_MAX_TOTAL_PEER_NUM) result = ESP_ERR_ESPNOW_FULL;
  else s.peers[s.peerCount++] = *peer;
  portEXIT_CRITICAL(&s_lock);
  return result;
}

esp_err_t esp_now_del_peer(const uint8_t *peer_addr) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer_addr) return ESP_ERR_ESPNOW_ARG;
  esp_err_t result = ESP_OK;
  portENTER_CRITICAL(&s_lock);
  int index = findPeer(peer_addr);
  if (index < 0) {
    result = ESP_ERR_ESPNOW_NOT_FOUND;
  } else {
    s.peers[index] = s.peers[--s.peerCount];
  }
  portEXIT_CRITICAL(&s_lock);
  return result;
}

esp_err_t esp_now_mod_peer(const esp_now_peer_info_t *peer) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer || (peer->channel > 13)) return ESP_ERR_ESPNOW_ARG;
  esp_err_t result = ESP_OK;
  portENTER_CRITICAL(&s_lock);
  int index = findPeer(peer->peer_addr);
  if (index < 0) result = ESP_ERR_ESPNOW_NOT_FOUND;
  else s.peers[index] = *peer;
  portEXIT_CRITICAL(&s_lock);
  return result;
}

esp_err_t esp_now_get_peer(const uint8_t *peer_addr, esp_now_peer_info_t *peer) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer_addr || !peer) return ESP_ERR_ESPNOW_ARG;
  int index = findPeer(peer_addr);
  if (index < 0) return ESP_ERR_ESPNOW_NOT_FOUND;
  *peer = s.peers[index];
  return ESP_OK;
}

esp_err_t esp_now_fetch_peer(bool from_head, esp_now_peer_info_t *peer) {
  static int cursor;
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer) return ESP_ERR_ESPNOW_ARG;
  if (from_head) cursor = 0;
  if (cursor >= s.peerCount) return ESP_ERR_ESPNOW_NOT_FOUND;
  *peer = s.peers[cursor++];
  return ESP_OK;
}

bool esp_now_is_peer_exist(const uint8_t *peer_addr) {
  return s.inited && peer_addr && findPeer(peer_addr) >= 0;
}

esp_err_t esp_now_get_peer_num(esp_now_peer_num_t *num) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!num) return ESP_ERR_ESPNOW_ARG;
  num->total_num = s.peerCount;
  num->encrypt_num = 0;
  for (int i = 0; i < s.peerCount; i++) num->encrypt_num += s.peers[i].encrypt ? 1 : 0;
  return ESP_OK;
}

esp_err_t esp_now_set_pmk(const uint8_t *pmk) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  return pmk ? ESP_OK : ESP_ERR_ESPNOW_ARG;
}

esp_err_t esp_now_set_peer_rate_config(const uint8_t *peer_addr, esp_now_rate_config_t *config) {
  if (!s.inited) return ESP_ERR_ESPNOW_NOT_INIT;
  if (!peer_addr || !config) return ESP_ERR_ESPNOW_ARG;
  return findPeer(peer_addr) >= 0 ? ESP_OK : ESP_ERR_ESPNOW_NOT_FOUND;
}

esp_err_t esp_now_set_wake_window(uint16_t) {
  return s.inited ? ESP_OK : ESP_ERR_ESPNOW_NOT_INIT;
}
}  // extern "C"

#endif
