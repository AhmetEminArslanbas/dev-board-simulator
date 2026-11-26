#include <SPI.h>
#include <LoRa.h>

const int SPREADING_FACTOR = 9;
int counter = 0;

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);  // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) {
    Serial.println("SX1276 not found: check wiring and 3.3V power");
    while (true) {}
  }
  LoRa.setSpreadingFactor(SPREADING_FACTOR);
  Serial.println("transmitter ready");
}

void loop() {
  unsigned long start = millis();
  LoRa.beginPacket();
  LoRa.print("packet ");
  LoRa.print(counter);
  LoRa.endPacket();
  Serial.print("sent: packet ");
  Serial.print(counter++);
  Serial.print(" (airtime ");
  Serial.print(millis() - start);
  Serial.println(" ms)");
  delay(700);
}
