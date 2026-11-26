// ESP-NOW sender: sends the potentiometer value to the receiver board every 100 ms.
#include <WiFi.h>
#include <esp_now.h>

// MAC of the board with id "receiver" (simulator MACs are derived from the part id; the receiver prints it too).
uint8_t receiverMac[6] = {0x24, 0x0A, 0xC4, 0xAC, 0x66, 0x70};
const int POT_PIN = 34;

void onSent(const esp_now_send_info_t *info, esp_now_send_status_t status) {
  Serial.printf("Delivery: %s\n", status == ESP_NOW_SEND_SUCCESS ? "OK" : "FAIL");
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  Serial.print("Sender MAC: ");
  Serial.println(WiFi.macAddress());
  if (esp_now_init() != ESP_OK) {
    Serial.println("esp_now_init failed");
    return;
  }
  esp_now_register_send_cb(onSent);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, receiverMac, 6);
  peer.channel = 0;
  peer.encrypt = false;
  if (esp_now_add_peer(&peer) != ESP_OK) Serial.println("add_peer failed");
}

void loop() {
  static unsigned long last = 0;
  if (millis() - last >= 100) {
    last = millis();
    uint16_t value = analogRead(POT_PIN);
    Serial.printf("Sending %u\n", value);
    esp_now_send(receiverMac, (const uint8_t *)&value, sizeof(value));
  }
}
