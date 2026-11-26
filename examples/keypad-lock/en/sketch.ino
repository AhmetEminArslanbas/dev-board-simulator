// Keypad and LiquidCrystal_I2C libraries are installed automatically on first compile.
#include <Keypad.h>
#include <Servo.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

const char PASSWORD[] = "1234";
const byte PASSWORD_LENGTH = 4;
const unsigned long OPEN_TIME_MS = 3000;

char keys[4][4] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'}
};
byte rowPins[4] = {9, 8, 7, 6};
byte colPins[4] = {5, 4, 3, 2};

Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);
LiquidCrystal_I2C lcd(0x27, 16, 2);
Servo lock;

char entered[PASSWORD_LENGTH + 1];
byte count = 0;
unsigned long openedAt = 0;
bool isOpen = false;

void showPrompt() {
  lcd.clear();
  lcd.print("Pass: ");
  for (byte i = 0; i < count; i++) lcd.print('*');
}

void setLocked(bool open) {
  isOpen = open;
  lock.write(open ? 90 : 0);
  if (open) openedAt = millis();
}

void checkPassword() {
  entered[count] = '\0';
  lcd.clear();
  if (strcmp(entered, PASSWORD) == 0) {
    lcd.print("Lock OPEN");
    setLocked(true);
  } else {
    lcd.print("Wrong password");
    delay(800);
  }
  count = 0;
}

void setup() {
  // The Keypad library configures row pins on the first scan (after 10 ms); keep them from floating until then
  for (byte r = 0; r < 4; r++) pinMode(rowPins[r], INPUT_PULLUP);
  lock.attach(10);
  setLocked(false);
  lcd.init();
  lcd.backlight();
  showPrompt();
}

void loop() {
  char key = keypad.getKey();
  if (key && !isOpen) {
    if (key == '#') {
      checkPassword();
    } else if (key == '*') {
      count = 0;
    } else if (count < PASSWORD_LENGTH) {
      entered[count++] = key;
    }
    if (!isOpen) showPrompt();
  }
  if (isOpen && millis() - openedAt >= OPEN_TIME_MS) {
    setLocked(false);
    showPrompt();
  }
}
