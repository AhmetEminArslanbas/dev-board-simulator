#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11);  // RX (from HC-06 TXD), TX (via divider to HC-06 RXD)
const int LED_PIN = 8;
String line;

void handleCommand(String cmd) {
  cmd.trim();
  if (cmd == "ON") {
    digitalWrite(LED_PIN, HIGH);
    bt.println("LED ON");
    Serial.println("LED ON");
  } else if (cmd == "OFF") {
    digitalWrite(LED_PIN, LOW);
    bt.println("LED OFF");
    Serial.println("LED OFF");
  } else {
    bt.println("? send ON or OFF");
  }
}

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
  pinMode(LED_PIN, OUTPUT);
  Serial.println("ready: send ON / OFF from phone");
}

void loop() {
  while (bt.available()) {
    char c = bt.read();
    if (c == '\n') {
      handleCommand(line);
      line = "";
    } else {
      line += c;
    }
  }
}
