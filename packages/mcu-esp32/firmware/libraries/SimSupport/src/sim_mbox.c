#include "sim_mbox.h"

#include "freertos/FreeRTOS.h"
#include "sdkconfig.h"

#if CONFIG_IDF_TARGET_ESP32
#define SIM_MBOX_BASE 0x3FF7E000u
#else
#define SIM_MBOX_BASE 0x600FE000u
#endif

#define MBOX_ID      0x000
#define MBOX_CMD     0x004
#define MBOX_TX_LEN  0x008
#define MBOX_STATUS  0x00c
#define MBOX_RX_LEN  0x010
#define MBOX_PENDING 0x014
#define MBOX_TX_BUF  0x400
#define MBOX_RX_BUF  0x800
#define MBOX_BUF     0x400
#define MBOX_MAGIC   0x424d4953u

#define REG(off) (*(volatile uint32_t *)(SIM_MBOX_BASE + (off)))
#define BYTE(off) (*(volatile uint8_t *)(SIM_MBOX_BASE + (off)))

static portMUX_TYPE s_lock = portMUX_INITIALIZER_UNLOCKED;

bool sim_mbox_present(void) {
  return REG(MBOX_ID) == MBOX_MAGIC;
}

int32_t sim_mbox_call(uint8_t op, const void *tx, size_t tx_len, void *rx, size_t rx_cap, size_t *rx_len) {
  const uint8_t *src = (const uint8_t *)tx;
  uint8_t *dst = (uint8_t *)rx;
  int32_t status;
  size_t n;

  if (rx_len) *rx_len = 0;
  if (!sim_mbox_present()) return SIM_MBOX_NO_SIM;
  if (tx_len > MBOX_BUF) tx_len = MBOX_BUF;
  // QEMU runs every vCPU on one thread under icount, so the critical section only
  // keeps the other core's requests from interleaving with this one.
  portENTER_CRITICAL(&s_lock);
  for (size_t i = 0; i < tx_len; i++) BYTE(MBOX_TX_BUF + i) = src[i];
  REG(MBOX_TX_LEN) = tx_len;
  REG(MBOX_CMD) = op;
  status = (int32_t)REG(MBOX_STATUS);
  n = REG(MBOX_RX_LEN);
  if (n > rx_cap) n = rx_cap;
  for (size_t i = 0; i < n; i++) dst[i] = BYTE(MBOX_RX_BUF + i);
  portEXIT_CRITICAL(&s_lock);
  if (rx_len) *rx_len = n;
  return status == -1 ? SIM_MBOX_NO_SIM : status;
}

uint32_t sim_mbox_take_pending(uint32_t mask) {
  uint32_t bits = REG(MBOX_PENDING) & mask;

  if (bits) REG(MBOX_PENDING) = bits;
  return bits;
}
