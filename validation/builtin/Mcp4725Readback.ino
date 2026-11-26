#include <Wire.h>
#include <Adafruit_MCP4725.h>

Adafruit_MCP4725 dac;

void setup() {
  Serial.begin(115200);
  dac.begin(0x62);
}

void loop() {
  for (int code = 0; code <= 4095; code += 1024) {
    dac.setVoltage(code, false, 0);
    delay(5);
    Serial.print("code ");
    Serial.print(code);
    Serial.print(" adc ");
    Serial.println(analogRead(A0));
  }
  delay(500);
}
