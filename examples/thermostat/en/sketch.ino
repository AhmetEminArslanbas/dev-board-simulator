// Thermostat: activates the relay (yellow LED = fan) when DHT22 temperature exceeds 28 C or PIR detects motion.
// While running, click the DHT22 to change temperature/humidity; clicking the PIR triggers motion.
#include <DHT.h>

const int DHT_PIN = 2, PIR_PIN = 3, RELAY_PIN = 7;
const float ON_TEMP = 28.0, OFF_TEMP = 27.0;  // hysteresis: prevents the relay from chattering
DHT dht(DHT_PIN, DHT22);
bool hot = false;

void setup() {
  Serial.begin(9600);
  pinMode(PIR_PIN, INPUT);
  pinMode(RELAY_PIN, OUTPUT);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  bool motion = digitalRead(PIR_PIN);
  if (isnan(t) || isnan(h)) {
    Serial.println("DHT22 read failed!");
  } else {
    if (t >= ON_TEMP) hot = true;
    if (t <= OFF_TEMP) hot = false;
    Serial.print("Temp: "); Serial.print(t, 1);
    Serial.print(" C  Humidity: "); Serial.print(h, 1);
    Serial.print(" %  Motion: "); Serial.println(motion ? "YES" : "no");
  }
  digitalWrite(RELAY_PIN, hot || motion ? HIGH : LOW);
  delay(2000);  // DHT22 can be read at most once every 2 seconds
}
