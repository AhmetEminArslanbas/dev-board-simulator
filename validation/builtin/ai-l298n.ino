const int ENA_PIN = 5;
const int IN1_PIN = 8;
const int IN2_PIN = 9;

void setup() {
  Serial.begin(9600);
  pinMode(ENA_PIN, OUTPUT);
  pinMode(IN1_PIN, OUTPUT);
  pinMode(IN2_PIN, OUTPUT);

  // Forward full speed
  digitalWrite(IN1_PIN, HIGH);
  digitalWrite(IN2_PIN, LOW);
  analogWrite(ENA_PIN, 255);
  Serial.println("Motor: FWD 255");
  delay(500);

  // Stop
  digitalWrite(IN1_PIN, LOW);
  digitalWrite(IN2_PIN, LOW);
  analogWrite(ENA_PIN, 0);
  Serial.println("Motor: STOP");
  delay(300);

  // Reverse medium PWM speed
  digitalWrite(IN1_PIN, LOW);
  digitalWrite(IN2_PIN, HIGH);
  analogWrite(ENA_PIN, 180);
  Serial.println("Motor: REV 180");
}

void loop() {
}
