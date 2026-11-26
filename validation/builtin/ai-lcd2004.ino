#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 20, 4);

void setup() {
  Serial.begin(9600);
  lcd.init();
  lcd.backlight();

  lcd.setCursor(0, 0);
  lcd.print("Line 1: Arduino Uno");
  lcd.setCursor(0, 1);
  lcd.print("Line 2: LCD 20x4 I2C");
  lcd.setCursor(0, 2);
  lcd.print("Line 3: Temp 24.5 C");
  lcd.setCursor(0, 3);
  lcd.print("Line 4: Status OK");

  Serial.println("LCD ok");
}

void loop() {
}
