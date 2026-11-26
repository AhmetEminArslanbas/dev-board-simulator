#include <Adafruit_NeoPixel.h>

const uint8_t LED_PIN = 6;
const uint16_t LED_COUNT = 16;

Adafruit_NeoPixel ring(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
uint16_t offset = 0;

void setup() {
  Serial.begin(9600);
  ring.begin();
  ring.setBrightness(40);  // düşük parlaklık = düşük akım (USB 500 mA sınırı)
  Serial.println("ready");
}

void loop() {
  for (uint16_t i = 0; i < LED_COUNT; i++) {
    uint16_t hue = offset + (uint32_t)i * 65536UL / LED_COUNT;
    ring.setPixelColor(i, ring.gamma32(ring.ColorHSV(hue)));
  }
  ring.show();
  offset += 512;
  delay(20);
}
