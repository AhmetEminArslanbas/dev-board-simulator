#include <Wire.h>

const uint8_t ADDR = 0x77;
uint16_t prom[8];

void command(uint8_t c) {
  Wire.beginTransmission(ADDR);
  Wire.write(c);
  Wire.endTransmission();
}

uint32_t readAdc(uint8_t convertCommand) {
  command(convertCommand);
  delay(10);
  command(0x00);
  Wire.requestFrom(ADDR, (uint8_t)3);
  uint32_t v = Wire.read();
  v = (v << 8) | Wire.read();
  v = (v << 8) | Wire.read();
  return v;
}

void setup() {
  Serial.begin(115200);
  Wire.begin();
  command(0x1E);
  delay(5);
  for (int i = 0; i < 8; i++) {
    command(0xA0 + i * 2);
    Wire.requestFrom(ADDR, (uint8_t)2);
    prom[i] = (Wire.read() << 8) | Wire.read();
  }
  uint16_t n = 0;
  uint16_t p[8];
  memcpy(p, prom, sizeof(p));
  p[7] &= 0xFF00;
  for (int i = 0; i < 16; i++) {
    n ^= (i & 1) ? (p[i >> 1] & 0xFF) : (p[i >> 1] >> 8);
    for (int b = 8; b > 0; b--) n = (n & 0x8000) ? (n << 1) ^ 0x3000 : (n << 1);
  }
  Serial.print("CRC ");
  Serial.println(((n >> 12) & 0xF) == (prom[7] & 0xF) ? "ok" : "bad");
}

void loop() {
  uint32_t d1 = readAdc(0x48);
  uint32_t d2 = readAdc(0x58);
  int32_t dT = (int32_t)d2 - ((int32_t)prom[5] << 8);
  int32_t temp = 2000 + ((int64_t)dT * prom[6]) / 8388608;
  int64_t off = ((int64_t)prom[2] << 16) + (((int64_t)prom[4] * dT) >> 7);
  int64_t sens = ((int64_t)prom[1] << 15) + (((int64_t)prom[3] * dT) >> 8);
  int32_t pressure = (((d1 * sens) >> 21) - off) >> 15;
  Serial.print("T ");
  Serial.print(temp / 100.0, 2);
  Serial.print(" P ");
  Serial.println(pressure / 100.0, 2);
  delay(1000);
}
