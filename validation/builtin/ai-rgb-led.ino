const int R_PIN = 9;
const int G_PIN = 10;
const int B_PIN = 11;

void setup() {
  Serial.begin(9600);
  pinMode(R_PIN, OUTPUT);
  pinMode(G_PIN, OUTPUT);
  pinMode(B_PIN, OUTPUT);

  analogWrite(R_PIN, 255);
  analogWrite(G_PIN, 128);
  analogWrite(B_PIN, 255);
  Serial.println("RGB: R=255 G=128 B=255");
}

void loop() {
}
