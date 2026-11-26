const int DIR_PIN = 2;
const int STEP_PIN = 3;
const int EN_PIN = 4;

void stepMany(int count, bool clockwise) {
  digitalWrite(DIR_PIN, clockwise ? HIGH : LOW);
  delayMicroseconds(5);
  for (int i = 0; i < count; i++) {
    digitalWrite(STEP_PIN, HIGH);
    delayMicroseconds(500);
    digitalWrite(STEP_PIN, LOW);
    delayMicroseconds(500);
  }
}

void setup() {
  Serial.begin(9600);
  pinMode(DIR_PIN, OUTPUT);
  pinMode(STEP_PIN, OUTPUT);
  pinMode(EN_PIN, OUTPUT);

  digitalWrite(EN_PIN, LOW); // Enable driver (active LOW)
  delay(20);

  stepMany(100, true);
  Serial.println("CW 100 steps done");
  delay(100);

  stepMany(50, false);
  Serial.println("CCW 50 steps done");
}

void loop() {
}
