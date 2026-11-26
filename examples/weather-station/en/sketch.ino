// Weather station: DS3231 clock, BME280 temperature/humidity/pressure; all on the same I2C bus, shown on OLED and serial.
// While running, click the BME280 and adjust temperature/humidity/pressure; the OLED updates immediately.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BME280.h>
#include <RTClib.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
Adafruit_BME280 bme;
RTC_DS3231 rtc;

void setup() {
  Serial.begin(9600);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (!bme.begin(0x76)) Serial.println(F("BME280 not found"));
  if (!rtc.begin()) Serial.println(F("DS3231 not found"));
  display.setTextColor(WHITE);
  Serial.println(F("Weather station ready"));
}

void loop() {
  DateTime now = rtc.now();
  float t = bme.readTemperature();
  float h = bme.readHumidity();
  float p = bme.readPressure() / 100.0;

  char clock[9];
  sprintf(clock, "%02d:%02d:%02d", now.hour(), now.minute(), now.second());

  display.clearDisplay();
  display.setTextSize(2);
  display.setCursor(0, 0);
  display.print(clock);
  display.setTextSize(1);
  display.setCursor(0, 24);
  display.print(F("Temp:     ")); display.print(t, 1); display.print(F(" C"));
  display.setCursor(0, 38);
  display.print(F("Humidity: ")); display.print(h, 0); display.print(F(" %"));
  display.setCursor(0, 52);
  display.print(F("Pressure: ")); display.print(p, 0); display.print(F(" hPa"));
  display.display();

  Serial.print(clock);
  Serial.print(F("  T=")); Serial.print(t, 1);
  Serial.print(F(" C  H=")); Serial.print(h, 0);
  Serial.print(F(" %  P=")); Serial.print(p, 0);
  Serial.println(F(" hPa"));
  delay(1000);
}
