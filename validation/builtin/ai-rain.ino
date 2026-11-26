const int RAIN_AO_PIN = A0;
const int RAIN_DO_PIN = 2;

void setup() {
  Serial.begin(9600);
  pinMode(RAIN_DO_PIN, INPUT);
}

void loop() {
  int ao = analogRead(RAIN_AO_PIN);
  int dout = digitalRead(RAIN_DO_PIN);
  Serial.print("Rain AO: ");
  Serial.print(ao);
  Serial.print(" DO: ");
  Serial.print(dout);
  Serial.print(" ");
  Serial.println(dout == LOW ? "RAIN" : "DRY");
  delay(400);
}
