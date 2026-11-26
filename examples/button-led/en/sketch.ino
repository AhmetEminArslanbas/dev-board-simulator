// Potentiometer sets LED brightness (PWM); button (INPUT_PULLUP) toggles the LED on/off.
const int BUTTON_PIN = 2;
const int LED_PIN = 9;
const int POT_PIN = A0;

bool enabled = true;
int lastButton = HIGH;
unsigned long lastChange = 0;

void setup() {
  Serial.begin(9600);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  pinMode(LED_PIN, OUTPUT);
  Serial.println("ready");
}

void loop() {
  int raw = analogRead(POT_PIN);
  int button = digitalRead(BUTTON_PIN);
  if (button != lastButton && millis() - lastChange > 50) {
    lastChange = millis();
    if (button == LOW) {
      enabled = !enabled;
      Serial.println(enabled ? "LED on" : "LED off");
    }
  }
  lastButton = button;
  analogWrite(LED_PIN, enabled ? raw / 4 : 0);

  static unsigned long lastPrint = 0;
  if (millis() - lastPrint >= 500) {
    lastPrint = millis();
    Serial.print("pot=");
    Serial.println(raw);
  }
}
