#include <math.h>

const int NTC_PIN = A0;
const float SERIES_RESISTOR = 10000.0;
const float NOMINAL_RESISTANCE = 10000.0;
const float NOMINAL_TEMP_K = 298.15; // 25 C
const float BETA = 3950.0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(NTC_PIN);
  if (raw > 0 && raw < 1023) {
    float rNtc = SERIES_RESISTOR * (float)raw / (1023.0 - (float)raw);
    float invT = (1.0 / NOMINAL_TEMP_K) + (log(rNtc / NOMINAL_RESISTANCE) / BETA);
    float tempC = (1.0 / invT) - 273.15;
    Serial.print("Temp: ");
    Serial.print(tempC, 1);
    Serial.println(" C");
  }
  delay(400);
}
