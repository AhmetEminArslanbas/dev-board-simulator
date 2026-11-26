const int GAS_AO_PIN = A0;
const int GAS_DO_PIN = 2;
const unsigned long PREHEAT_MS = 21000UL;

unsigned long lastRead = 0;

void setup() {
  Serial.begin(9600);
  pinMode(GAS_DO_PIN, INPUT);
  Serial.println("MQ-2 preheating");
}

void loop() {
  unsigned long now = millis();
  if (now < PREHEAT_MS) return;
  if (lastRead != 0 && now - lastRead < 500UL) return;
  lastRead = now;

  int ao = analogRead(GAS_AO_PIN);
  int dout = digitalRead(GAS_DO_PIN);
  Serial.print("Gas AO: ");
  Serial.print(ao);
  Serial.print(" DO: ");
  Serial.print(dout);
  Serial.print(" ");
  Serial.println(dout == LOW ? "ALARM" : "OK");
}
