#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11);  // RX (HC-06 TXD'den), TX (bolucu uzerinden HC-06 RXD'ye)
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
    bt.println("? ON veya OFF gonder");
  }
}

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
  pinMode(LED_PIN, OUTPUT);
  Serial.println("hazir: telefondan ON / OFF gonder");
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
