#include <SPI.h>
#include <LoRa.h>

const int SPREADING_FACTOR = 9;
int counter = 0;

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);  // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) {
    Serial.println("SX1276 bulunamadi: kablolari ve 3.3V beslemeyi kontrol et");
    while (true) {}
  }
  LoRa.setSpreadingFactor(SPREADING_FACTOR);
  Serial.println("verici hazir");
}

void loop() {
  unsigned long start = millis();
  LoRa.beginPacket();
  LoRa.print("paket ");
  LoRa.print(counter);
  LoRa.endPacket();
  Serial.print("gonderildi: paket ");
  Serial.print(counter++);
  Serial.print(" (havada ");
  Serial.print(millis() - start);
  Serial.println(" ms)");
  delay(700);
}
