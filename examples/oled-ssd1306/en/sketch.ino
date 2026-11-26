// Adafruit SSD1306 and Adafruit GFX libraries are installed automatically on first compile.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.print("Hello OLED");
  display.setTextSize(2);
  display.setCursor(0, 16);
  display.print(millis() / 1000);
  display.print(" s");
  display.drawRect(0, 40, 60, 24, SSD1306_WHITE);
  display.fillCircle(100, 50, 10, SSD1306_WHITE);
  display.display();
  delay(100);
}
