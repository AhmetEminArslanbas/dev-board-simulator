const int SOIL_AO_PIN = A0;
const int SOIL_DO_PIN = 2;

void setup() {
  Serial.begin(9600);
  pinMode(SOIL_DO_PIN, INPUT);
}

void loop() {
  int ao = analogRead(SOIL_AO_PIN);
  int dout = digitalRead(SOIL_DO_PIN);
  Serial.print("Soil AO: ");
  Serial.print(ao);
  Serial.print(" DO: ");
  Serial.print(dout);
  Serial.print(" ");
  Serial.println(dout == HIGH ? "DRY" : "WET");
  delay(400);
}
