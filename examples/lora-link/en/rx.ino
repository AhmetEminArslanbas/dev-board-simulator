#include <SPI.h>
#include <LoRa.h>

const int SPREADING_FACTOR = 9;  // must match the transmitter

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2);  // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) {
    Serial.println("SX1276 not found: check wiring and 3.3V power");
    while (true) {}
  }
  LoRa.setSpreadingFactor(SPREADING_FACTOR);
  Serial.println("receiver ready");
}

void loop() {
  if (LoRa.parsePacket() == 0) return;
  Serial.print("received: ");
  while (LoRa.available()) Serial.print((char)LoRa.read());
  Serial.print("  RSSI ");
  Serial.print(LoRa.packetRssi());
  Serial.print(" dBm, SNR ");
  Serial.println(LoRa.packetSnr());
}
