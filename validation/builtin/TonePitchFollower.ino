// Arduino IDE 02.Digital/tonePitchFollower
void setup() {
  Serial.begin(9600);
}

void loop() {
  int sensorReading = analogRead(A0);
  Serial.println(sensorReading);
  int thisPitch = map(sensorReading, 400, 1000, 100, 1000);
  tone(9, thisPitch, 10);
  delay(1);
}
