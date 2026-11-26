// Eğim ölçer: MPU6050 ivmeölçerinden pitch/roll açısını seri porta yazar.
// Çalışırken MPU6050'ye tıklayıp ivme X/Y/Z değerlerini kaydır (örn. Y=0.5, Z=0.866 → roll ≈ 30°).
#include <Wire.h>
#include <MPU6050_light.h>

MPU6050 mpu(Wire);

void setup() {
  Serial.begin(9600);
  Wire.begin();
  if (mpu.begin() != 0) {
    Serial.println(F("MPU6050 bulunamadi"));
    while (true) {}
  }
  Serial.println(F("MPU6050 hazir"));
}

void loop() {
  mpu.update();
  Serial.print(F("pitch="));
  Serial.print(mpu.getAccAngleY(), 1);
  Serial.print(F(" roll="));
  Serial.println(mpu.getAccAngleX(), 1);
  delay(200);
}
