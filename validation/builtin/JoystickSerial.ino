// Analog joystick modülü: eksen ve buton okuma
const int swPin = 2;
const int xPin = A0;
const int yPin = A1;

void setup() {
  pinMode(swPin, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  Serial.print("X: ");
  Serial.print(analogRead(xPin));
  Serial.print(" Y: ");
  Serial.print(analogRead(yPin));
  Serial.print(" SW: ");
  Serial.println(digitalRead(swPin));
  delay(100);
}
