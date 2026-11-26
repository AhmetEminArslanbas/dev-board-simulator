// Tilt meter: prints pitch/roll angle from the MPU6050 accelerometer to the serial port.
// While running, click the MPU6050 and adjust accel X/Y/Z sliders (e.g. Y=0.5, Z=0.866 -> roll ~ 30 deg).
#include <Wire.h>
#include <MPU6050_light.h>

MPU6050 mpu(Wire);

void setup() {
  Serial.begin(9600);
  Wire.begin();
  if (mpu.begin() != 0) {
    Serial.println(F("MPU6050 not found"));
    while (true) {}
  }
  Serial.println(F("MPU6050 ready"));
}

void loop() {
  mpu.update();
  Serial.print(F("pitch="));
  Serial.print(mpu.getAccAngleY(), 1);
  Serial.print(F(" roll="));
  Serial.println(mpu.getAccAngleX(), 1);
  delay(200);
}
