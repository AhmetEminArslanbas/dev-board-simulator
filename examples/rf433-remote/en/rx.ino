#include <RCSwitch.h>

RCSwitch receiver = RCSwitch();
const int LED_PIN = 6;

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
  receiver.enableReceive(0);  // interrupt 0 = pin 2
  Serial.println("receiver ready");
}

void loop() {
  if (!receiver.available()) return;
  unsigned long value = receiver.getReceivedValue();
  Serial.print("received: ");
  Serial.print(value);
  Serial.print(" (");
  Serial.print(receiver.getReceivedBitlength());
  Serial.println(" bit)");
  if (value == 5393) digitalWrite(LED_PIN, HIGH);
  if (value == 5396) digitalWrite(LED_PIN, LOW);
  receiver.resetAvailable();
}
