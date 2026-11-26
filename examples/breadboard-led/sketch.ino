// Breadboard üzerinde LED: D9 -> 220 Ω -> LED -> GND
void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  digitalWrite(9, HIGH);
  delay(500);
  digitalWrite(9, LOW);
  delay(500);
}
