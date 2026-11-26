// ESP32 DevKit V1: potentiometer on GPIO34 (ADC1_CH6) drawn as a filling bar on a MAX7219 8x8 matrix (VSPI).
#include <SPI.h>

const int POT_PIN = 34;
const int CS_PIN = 5;  // VSPI: SCK=GPIO18, MOSI=GPIO23 (the matrix has no MISO)

void max7219Write(uint8_t reg, uint8_t value) {
  digitalWrite(CS_PIN, LOW);
  SPI.transfer(reg);
  SPI.transfer(value);
  digitalWrite(CS_PIN, HIGH);
}

void setup() {
  Serial.begin(115200);
  pinMode(CS_PIN, OUTPUT);
  digitalWrite(CS_PIN, HIGH);
  SPI.begin(18, 19, 23);
  SPI.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  max7219Write(0x0F, 0);  // display test off
  max7219Write(0x09, 0);  // no digit decoding
  max7219Write(0x0B, 7);  // scan all 8 rows
  max7219Write(0x0A, 4);  // intensity
  max7219Write(0x0C, 1);  // leave shutdown
  Serial.println("ready");
}

void loop() {
  int raw = analogRead(POT_PIN);
  int mv = analogReadMilliVolts(POT_PIN);
  int dots = map(raw, 0, 4095, 0, 64);
  for (int row = 0; row < 8; row++) {
    int lit = constrain(dots - (7 - row) * 8, 0, 8);  // fill from the bottom row up
    max7219Write(row + 1, (uint8_t)(0xFF00 >> lit));
  }
  Serial.printf("raw=%d mV=%d\n", raw, mv);
  delay(200);
}
