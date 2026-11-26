// Raspberry Pi Pico: onboard LED (GP25) blinks, OLED (I2C0: GP4/GP5) shows uptime and button (GP14) press count.
// Adafruit SSD1306 and Adafruit GFX libraries are installed automatically on first compile.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);

const int BUTTON_PIN = 14;
unsigned long lastBlink = 0;
unsigned long lastDraw = 0;
unsigned long lastPrint = 0;
bool ledOn = false;
bool wasPressed = false;
int presses = 0;

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  Wire.begin();
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  unsigned long now = millis();

  if (now - lastBlink >= 500) {
    lastBlink = now;
    ledOn = !ledOn;
    digitalWrite(LED_BUILTIN, ledOn);
  }

  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  if (pressed && !wasPressed) presses++;
  wasPressed = pressed;

  if (now - lastDraw >= 250) {
    lastDraw = now;
    display.clearDisplay();
    display.setTextSize(1);
    display.setCursor(0, 0);
    display.print("Raspberry Pi Pico");
    display.setTextSize(2);
    display.setCursor(0, 20);
    display.print(now / 1000);
    display.print(" s");
    display.setTextSize(1);
    display.setCursor(0, 48);
    display.print("Button: ");
    display.print(presses);
    display.display();
  }

  if (now - lastPrint >= 1000) {
    lastPrint = now;
    Serial.print("presses=");
    Serial.println(presses);
  }
}
