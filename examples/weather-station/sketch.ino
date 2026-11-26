// Hava istasyonu: DS3231 saat, BME280 sıcaklık/nem/basınç; hepsi aynı I2C hattında, OLED'de ve seri portta.
// Çalışırken BME280'e tıklayıp sıcaklık/nem/basıncı kaydır; OLED anında değişir.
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
  if (!bme.begin(0x76)) Serial.println(F("BME280 yok"));
  if (!rtc.begin()) Serial.println(F("DS3231 yok"));
  display.setTextColor(WHITE);
  Serial.println(F("Hava istasyonu hazir"));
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
  display.print(F("Sicaklik: ")); display.print(t, 1); display.print(F(" C"));
  display.setCursor(0, 38);
  display.print(F("Nem:      ")); display.print(h, 0); display.print(F(" %"));
  display.setCursor(0, 52);
  display.print(F("Basinc:   ")); display.print(p, 0); display.print(F(" hPa"));
  display.display();

  Serial.print(clock);
  Serial.print(F("  T=")); Serial.print(t, 1);
  Serial.print(F(" C  H=")); Serial.print(h, 0);
  Serial.print(F(" %  P=")); Serial.print(p, 0);
  Serial.println(F(" hPa"));
  delay(1000);
}
