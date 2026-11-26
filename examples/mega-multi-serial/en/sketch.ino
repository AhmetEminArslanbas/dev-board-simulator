// Mega: Serial1 TX1 (18) -> RX1 (19) loopback; A8 potentiometer sets the LED brightness.
void setup() {
  Serial.begin(115200);
  Serial1.begin(9600);
  pinMode(13, OUTPUT);
}

void loop() {
  int raw = analogRead(A8);
  analogWrite(13, raw / 4);

  Serial1.print("A8=");
  Serial1.println(raw);
  delay(100);

  String echoed = "";
  while (Serial1.available()) echoed += (char)Serial1.read();
  Serial.print("Serial1 loopback: ");
  Serial.print(echoed);
}
