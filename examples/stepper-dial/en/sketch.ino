#include <Stepper.h>

const int STEPS_PER_REV = 2048;
const int CHUNK = 32;

// Pin order 8, 10, 9, 11 is the coil order the Stepper library needs for ULN2003 IN1..IN4 on pins 8..11.
Stepper stepper(STEPS_PER_REV, 8, 10, 9, 11);
int position = 0;

void setup() {
  Serial.begin(9600);
  stepper.setSpeed(12);
  Serial.println("stepper-dial ready");
}

void loop() {
  int target = map(analogRead(A0), 0, 1023, 0, STEPS_PER_REV / 2);
  int delta = target - position;
  if (abs(delta) < 4) return;
  int n = constrain(delta, -CHUNK, CHUNK);
  stepper.step(n);
  position += n;
  if (abs(target - position) < 4) {
    Serial.print("deg=");
    Serial.println(position * 360L / STEPS_PER_REV);
  }
}
