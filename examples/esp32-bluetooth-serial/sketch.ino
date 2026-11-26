#include <BluetoothSerial.h>

BluetoothSerial SerialBT;

const int LED_PIN = 23;
String line;

void onBluetoothEvent(esp_spp_cb_event_t event, esp_spp_cb_param_t *param) {
  if (event == ESP_SPP_SRV_OPEN_EVT) Serial.println("Phone connected");
  else if (event == ESP_SPP_CLOSE_EVT) Serial.println("Phone disconnected");
}

void handleCommand(const String &command) {
  if (command == "on") {
    digitalWrite(LED_PIN, HIGH);
    SerialBT.println("LED is on");
    Serial.println("LED on");
  } else if (command == "off") {
    digitalWrite(LED_PIN, LOW);
    SerialBT.println("LED is off");
    Serial.println("LED off");
  } else {
    SerialBT.println("Unknown command: " + command);
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  SerialBT.register_callback(onBluetoothEvent);
  if (!SerialBT.begin("ESP32-Sim")) {
    Serial.println("Bluetooth failed to start");
    return;
  }
  Serial.println("Bluetooth ready: ESP32-Sim");
}

void loop() {
  while (SerialBT.available()) {
    char c = (char)SerialBT.read();
    if (c == '\n') {
      line.trim();
      if (line.length()) handleCommand(line);
      line = "";
    } else if (line.length() < 64) {
      line += c;
    }
  }
  delay(5);
}
