// Parking sensor: HC-SR04 measures distance, buzzer beeps faster as you get closer, servo acts as a distance gauge.
// While the simulation is running, click the sensor and adjust the distance in the right-hand panel.
#include <Servo.h>

const int TRIG = 9, ECHO = 10, BUZZER = 8, SERVO = 6;
Servo gauge;

float readDistanceCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long echo = pulseIn(ECHO, HIGH, 30000);
  return echo == 0 ? -1 : echo * 0.0343 / 2;
}

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  gauge.attach(SERVO);
}

void loop() {
  float d = readDistanceCm();
  Serial.print("Distance: ");
  if (d < 0) Serial.println("out of range");
  else { Serial.print(d, 1); Serial.println(" cm"); }

  gauge.write(d < 0 ? 180 : map(constrain((int)d, 0, 200), 0, 200, 0, 180));

  if (d > 0 && d < 10) {
    tone(BUZZER, 1500);  // very close: continuous beep
    delay(100);
  } else if (d > 0 && d < 100) {
    tone(BUZZER, 1000, 60);
    delay(60 + d * 6);  // beeps get faster as you get closer
  } else {
    noTone(BUZZER);
    delay(200);
  }
}
