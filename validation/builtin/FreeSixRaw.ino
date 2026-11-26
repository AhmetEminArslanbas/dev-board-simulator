#include <FreeSixIMU.h>
#include <FIMU_ADXL345.h>
#include <FIMU_ITG3200.h>
#include <Wire.h>

FreeSixIMU sixDOF = FreeSixIMU();

void setup() {
  Serial.begin(9600);
  Wire.begin();
  sixDOF.init();
}

void loop() {
  int raw[6];
  float q[4];
  sixDOF.getRawValues(raw);
  sixDOF.getQ(q);
  for (int i = 0; i < 6; i++) { Serial.print(raw[i]); Serial.print(' '); }
  Serial.print(q[0], 3); Serial.print(' '); Serial.println(q[1], 3);
  delay(500);
}
