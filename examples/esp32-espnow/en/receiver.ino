// ESP-NOW receiver: prints the received value and shows it as LED brightness.
#include <WiFi.h>
#include <esp_now.h>

const int LED_PIN = 23;

void onReceive(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len != sizeof(uint16_t)) return;
  uint16_t value;
  memcpy(&value, data, sizeof(value));
  analogWrite(LED_PIN, value >> 4);  // 12-bit reading to 8-bit duty
  Serial.printf("Received: %u\n", value);
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  WiFi.mode(WIFI_STA);
  Serial.print("Receiver MAC: ");
  Serial.println(WiFi.macAddress());
  if (esp_now_init() != ESP_OK) {
    Serial.println("esp_now_init failed");
    return;
  }
  esp_now_register_recv_cb(onReceive);
}

void loop() {
  delay(100);
}
