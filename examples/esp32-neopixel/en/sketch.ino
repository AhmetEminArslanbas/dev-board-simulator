// ESP32 DevKit V1 + 8-LED NeoPixel strip on GPIO4: a moving rainbow (Adafruit_NeoPixel drives it with the RMT).
#include <Adafruit_NeoPixel.h>

const uint8_t LED_PIN = 4;
const uint16_t LED_COUNT = 8;

Adafruit_NeoPixel strip(LED_COUNT, LED_PIN, NEO_GRB + NEO_KHZ800);
uint16_t offset = 0;

void setup() {
  Serial.begin(115200);
  strip.begin();
  strip.setBrightness(60);
  Serial.println("ready");
}

void loop() {
  for (uint16_t i = 0; i < LED_COUNT; i++) {
    uint16_t hue = offset + (uint32_t)i * 65536UL / LED_COUNT;
    strip.setPixelColor(i, strip.gamma32(strip.ColorHSV(hue)));
  }
  strip.show();
  offset += 512;
  delay(20);
}
