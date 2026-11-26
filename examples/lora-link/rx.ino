#include <SPI.h>
#include <LoRa.h>

const int SPREADING_FACTOR = 9;  // vericiyle ayni olmali

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);  // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) {
    Serial.println("SX1276 bulunamadi: kablolari ve 3.3V beslemeyi kontrol et");
    while (true) {}
  }
  LoRa.setSpreadingFactor(SPREADING_FACTOR);
  Serial.println("alici hazir");
}

void loop() {
  if (LoRa.parsePacket() == 0) return;
  Serial.print("alindi: ");
  while (LoRa.available()) Serial.print((char)LoRa.read());
  Serial.print("  RSSI ");
  Serial.print(LoRa.packetRssi());
  Serial.print(" dBm, SNR ");
  Serial.println(LoRa.packetSnr());
}
