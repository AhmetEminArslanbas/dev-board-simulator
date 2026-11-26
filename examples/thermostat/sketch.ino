// Termostat: DHT22 sıcaklığı 28 °C'yi geçerse ya da PIR hareket görürse röle çeker (sarı LED = fan).
// Çalışırken DHT22'ye tıklayıp sıcaklığı/nemi değiştir; PIR'e tıklamak hareket oluşturur.
#include <DHT.h>

const int DHT_PIN = 2, PIR_PIN = 3, RELAY_PIN = 7;
const float ON_TEMP = 28.0, OFF_TEMP = 27.0;  // histerezis: röle sürekli açılıp kapanmasın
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
    Serial.println("DHT22 okunamadi!");
  } else {
    if (t >= ON_TEMP) hot = true;
    if (t <= OFF_TEMP) hot = false;
    Serial.print("Sicaklik: "); Serial.print(t, 1);
    Serial.print(" C  Nem: "); Serial.print(h, 1);
    Serial.print(" %  Hareket: "); Serial.println(motion ? "VAR" : "yok");
  }
  digitalWrite(RELAY_PIN, hot || motion ? HIGH : LOW);
  delay(2000);  // DHT22 en fazla 2 saniyede bir okunabilir
}
