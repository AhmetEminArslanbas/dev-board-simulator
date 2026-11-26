// LDR modülü ile gece lambası (AO -> A0, eşik 512)
const int ldrPin = A0;
const int ledPin = 13;

void setup() {
  pinMode(ledPin, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int value = analogRead(ldrPin);
  Serial.println(value);
  digitalWrite(ledPin, value > 512 ? HIGH : LOW);
  delay(100);
}
