#include <SPI.h>
#include <RF24.h>

RF24 radio(9, 10);
const byte address[6] = "00001";
const int LED_PIN = 6;

struct Message {
  uint8_t command;
  uint16_t counter;
};

bool ledOn = false;

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
  if (!radio.begin()) {
    Serial.println("nRF24 bulunamadi: kablolari ve 3.3V beslemeyi kontrol et");
    while (true) {}
  }
  radio.setPayloadSize(sizeof(Message));
  radio.setPALevel(RF24_PA_LOW);
  radio.openReadingPipe(0, address);
  radio.startListening();
  Serial.println("alici hazir");
}

void loop() {
  if (!radio.available()) return;
  Message msg;
  radio.read(&msg, sizeof(msg));
  if (msg.command == 1) {
    ledOn = !ledOn;
    digitalWrite(LED_PIN, ledOn);
  }
  Serial.print(msg.command ? "BUTON" : "kalp atisi");
  Serial.print(" paketi #");
  Serial.print(msg.counter);
  Serial.print(", LED ");
  Serial.println(ledOn ? "acik" : "kapali");
}
