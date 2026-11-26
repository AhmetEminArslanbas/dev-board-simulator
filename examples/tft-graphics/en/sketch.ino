#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>

const uint8_t CS_PIN = 10;
const uint8_t DC_PIN = 9;

Adafruit_ILI9341 tft(CS_PIN, DC_PIN);
uint16_t counter = 0;

void drawStatic() {
  tft.fillScreen(ILI9341_BLACK);
  tft.setTextColor(ILI9341_YELLOW);
  tft.setTextSize(2);
  tft.setCursor(20, 10);
  tft.print("ILI9341 demo");
  tft.drawRect(10, 40, 220, 100, ILI9341_WHITE);
  tft.fillCircle(60, 200, 30, ILI9341_RED);
  tft.fillTriangle(120, 230, 160, 170, 200, 230, ILI9341_GREEN);
  tft.drawLine(10, 260, 230, 300, ILI9341_CYAN);
}

void setup() {
  Serial.begin(9600);
  tft.begin();
  tft.setRotation(0);
  drawStatic();
  Serial.println("ready");
}

void loop() {
  // redraw only the changed region: clearing the whole screen is slow over SPI
  tft.fillRect(12, 42, 216, 96, ILI9341_BLACK);
  int bar = 10 + (counter * 7) % 190;
  tft.fillRect(20, 60, bar, 20, ILI9341_BLUE);
  tft.setTextColor(ILI9341_WHITE);
  tft.setTextSize(3);
  tft.setCursor(20, 95);
  tft.print(counter);
  counter++;
  delay(200);
}
