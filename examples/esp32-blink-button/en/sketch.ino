// ESP32 DevKit V1: LED blinks on D23 (500 ms), the button on D4 is read with INPUT_PULLUP and counted with an interrupt.
const int LED_PIN = 23;
const int BUTTON_PIN = 4;

volatile unsigned long presses = 0;
unsigned long lastToggle = 0;
unsigned long reportedPresses = 0;
bool ledOn = false;
bool lastPressed = false;

void IRAM_ATTR onPress() {
  presses++;
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(BUTTON_PIN), onPress, FALLING);
  Serial.println("ready");
}

void loop() {
  if (millis() - lastToggle >= 500) {
    lastToggle = millis();
    ledOn = !ledOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
  }
  bool pressed = digitalRead(BUTTON_PIN) == LOW;
  if (pressed != lastPressed) {
    lastPressed = pressed;
    Serial.println(pressed ? "button: pressed" : "button: released");
  }
  if (presses != reportedPresses) {
    reportedPresses = presses;
    Serial.print("presses=");
    Serial.println(reportedPresses);
  }
  delay(5);
}
