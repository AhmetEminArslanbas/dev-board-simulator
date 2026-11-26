#include <TM1637Display.h>

const uint8_t CLK_PIN = 2;
const uint8_t DIO_PIN = 3;

TM1637Display display(CLK_PIN, DIO_PIN);
unsigned long lastTick = 0;
unsigned int seconds = 0;

void show(unsigned int total) {
  // dakika:saniye; 0b01000000 ikinci hanenin noktasını (iki nokta üst üste) yakar
  display.showNumberDecEx((total / 60) * 100 + total % 60, 0b01000000, true);
}

void setup() {
  Serial.begin(9600);
  display.setBrightness(5);
  show(0);
  Serial.println("ready");
}

void loop() {
  if (millis() - lastTick >= 1000) {
    lastTick += 1000;
    seconds = (seconds + 1) % 6000;
    show(seconds);
  }
}
