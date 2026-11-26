// LiquidCrystal_I2C kütüphanesi ilk derlemede otomatik kurulur.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(1, 0);
  lcd.print("Merhaba Arduino");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("Sure: ");
  lcd.print(millis() / 1000);
  lcd.print(" s   ");
  delay(200);
}
