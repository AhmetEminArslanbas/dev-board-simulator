// ESP32 DevKit V1 + NEO-6M GPS: the NMEA sentences arrive on Serial2 (UART2) and are copied to the serial monitor.
const int GPS_RX = 16;  // ESP32 RX2 <- GPS TX
const int GPS_TX = 17;  // ESP32 TX2 -> GPS RX
const uint32_t GPS_BAUD = 9600;

String line;

void setup() {
  Serial.begin(115200);
  Serial2.begin(GPS_BAUD, SERIAL_8N1, GPS_RX, GPS_TX);
  Serial.println("Waiting for GPS...");
}

void loop() {
  while (Serial2.available()) {
    char c = Serial2.read();
    if (c == '\n') {
      line.trim();
      if (line.startsWith("$")) Serial.println(line);
      line = "";
    } else if (line.length() < 120) {
      line += c;
    }
  }
}
