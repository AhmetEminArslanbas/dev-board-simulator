// ESP32 DevKit V1 + 16x2 I2C LCD (PCF8574 backpack, address 0x27) on SDA=GPIO21 / SCL=GPIO22.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(1, 0);
  lcd.print("Merhaba ESP32");
  Serial.println("lcd ready");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("Sure: ");
  lcd.print(millis() / 1000);
  lcd.print(" s   ");
  delay(200);
}
