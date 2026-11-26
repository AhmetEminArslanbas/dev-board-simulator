#include <RCSwitch.h>

RCSwitch sender = RCSwitch();
const unsigned long CODE_ON = 5393;
const unsigned long CODE_OFF = 5396;
bool on = false;

void setup() {
  Serial.begin(9600);
  sender.enableTransmit(10);
}

void loop() {
  on = !on;
  sender.send(on ? CODE_ON : CODE_OFF, 24);
  Serial.print("gonderildi: ");
  Serial.println(on ? CODE_ON : CODE_OFF);
  delay(1000);
}
