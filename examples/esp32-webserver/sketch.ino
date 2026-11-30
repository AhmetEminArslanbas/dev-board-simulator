// A small web server: the page shows the potentiometer and switches the LED.
#include <WiFi.h>
#include <WebServer.h>

const char *ssid = "HomeWiFi";
const char *password = "12345678";
const int LED_PIN = 23;
const int POT_PIN = 34;

WebServer server(80);
bool ledOn = false;

void handleRoot() {
  String html = "<!DOCTYPE html><html><head><meta charset='utf-8'><title>ESP32</title>"
                "<meta http-equiv='refresh' content='2'></head><body style='font-family:sans-serif'>"
                "<h1>ESP32 web sunucusu</h1>";
  html += "<p>Potansiyometre: <b>" + String(analogRead(POT_PIN)) + "</b> / 4095</p>";
  html += "<p>LED: <b>" + String(ledOn ? "AÇIK" : "KAPALI") + "</b></p>";
  html += "<p><a href='/led?on=1'>Yak</a> | <a href='/led?on=0'>Söndür</a></p></body></html>";
  server.send(200, "text/html; charset=utf-8", html);
}

void handleLed() {
  ledOn = server.arg("on") == "1";
  digitalWrite(LED_PIN, ledOn);
  Serial.printf("LED %s (from %s)\n", ledOn ? "on" : "off", server.client().remoteIP().toString().c_str());
  server.sendHeader("Location", "/");
  server.send(303);
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) delay(100);
  Serial.print("Kartin IP adresi (sanal ag): ");
  Serial.println(WiFi.localIP());
  server.on("/", handleRoot);
  server.on("/led", handleLed);
  server.onNotFound([] { server.send(404, "text/plain", "Not found"); });
  server.begin();
  Serial.println("server started -- bilgisayarda acmak icin ust cubuktaki Web sayfasi dugmesine tikla");
}

void loop() {
  server.handleClient();
  delay(2);
}
