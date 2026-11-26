// Connects to the simulator's virtual WiFi, fetches a web page and watches the signal.
#include <WiFi.h>
#include <HTTPClient.h>

const char *ssid = "HomeWiFi";
const char *password = "12345678";
const int LED_PIN = 23;  // on while connected

void fetchPage() {
  HTTPClient http;
  http.begin("http://example.com/");
  int code = http.GET();
  if (code > 0) {
    String body = http.getString();
    int start = body.indexOf("<title>");
    int end = body.indexOf("</title>");
    Serial.printf("HTTP %d, %u bytes, title: %s\n", code, body.length(),
                  start >= 0 && end > start ? body.substring(start + 7, end).c_str() : "?");
  } else {
    Serial.printf("HTTP error: %s\n", http.errorToString(code).c_str());
  }
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  Serial.printf("Connecting to %s", ssid);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(250);
    Serial.print('.');
  }
  Serial.println();
  Serial.print("IP: ");
  Serial.println(WiFi.localIP());
  Serial.print("MAC: ");
  Serial.println(WiFi.macAddress());
  fetchPage();
}

void loop() {
  static unsigned long last = 0;
  bool connected = WiFi.status() == WL_CONNECTED;
  digitalWrite(LED_PIN, connected);
  if (millis() - last >= 2000) {
    last = millis();
    if (connected) Serial.printf("RSSI: %d dBm\n", WiFi.RSSI());
    else Serial.println("WiFi lost, reconnecting...");
  }
  delay(50);
}
