const int SOUND_AO_PIN = A0;
const int SOUND_DO_PIN = 2;

void setup() {
  Serial.begin(9600);
  pinMode(SOUND_DO_PIN, INPUT);
}

void loop() {
  int ao = analogRead(SOUND_AO_PIN);
  int dout = digitalRead(SOUND_DO_PIN);
  Serial.print("Sound AO: ");
  Serial.print(ao);
  Serial.print(" DO: ");
  Serial.print(dout);
  Serial.print(" ");
  Serial.println(dout == HIGH ? "LOUD" : "QUIET");
  delay(400);
}
