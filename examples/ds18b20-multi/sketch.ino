#include <OneWire.h>
#include <DallasTemperature.h>

OneWire oneWire(2);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
  Serial.print("sensor sayisi: ");
  Serial.println(sensors.getDeviceCount());
}

void loop() {
  sensors.requestTemperatures();
  Serial.print("T1=");
  Serial.print(sensors.getTempCByIndex(0), 1);
  Serial.print(" T2=");
  Serial.println(sensors.getTempCByIndex(1), 1);
  delay(500);
}
