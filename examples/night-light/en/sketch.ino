// Night light that glows blue in the dark; NTC temperature is printed to the serial port.
const int PIN_RED = 9;
const int PIN_GREEN = 10;
const int PIN_BLUE = 11;
const float BETA = 3950;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(A0);  // higher in the dark
  int blue = constrain(map(light, 300, 900, 0, 255), 0, 255);
  analogWrite(PIN_RED, 0);
  analogWrite(PIN_GREEN, 0);
  analogWrite(PIN_BLUE, blue);

  float celsius = 1 / (log(1 / (1023. / analogRead(A1) - 1)) / BETA + 1.0 / 298.15) - 273.15;

  Serial.print("light=");
  Serial.print(light);
  Serial.print(" blue=");
  Serial.print(blue);
  Serial.print(" temp=");
  Serial.println(celsius, 1);
  delay(500);
}
