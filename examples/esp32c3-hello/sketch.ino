String line;
unsigned long lastReport = 0;

void setup() {
  Serial.begin(115200);
  Serial.println("hello");
}

void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      Serial.println("echo:" + line);
      line = "";
    } else if (c != '\r') {
      line += c;
    }
  }
  if (millis() - lastReport >= 500) {
    lastReport = millis();
    Serial.print("t=");
    Serial.println(lastReport);
  }
}
