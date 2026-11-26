#include <SPI.h>
#include <RF24.h>

RF24 radio(9, 10);
const byte address[6] = "00001";

struct Message {
  uint8_t command;  // 0 = heartbeat, 1 = button pressed
  uint16_t counter;
};

uint16_t counter = 0;
unsigned long lastHeartbeat = 0;
bool lastButton = HIGH;

void send(uint8_t command) {
  Message msg = {command, counter++};
  bool ok = radio.write(&msg, sizeof(msg));
  Serial.print(command ? "BUTON #" : "kalp atisi #");
  Serial.print(msg.counter);
  Serial.println(ok ? " -> ACK alindi" : " -> ACK YOK (MAX_RT)");
}

void setup() {
  Serial.begin(9600);
  pinMode(2, INPUT_PULLUP);
  if (!radio.begin()) {
    Serial.println("nRF24 bulunamadi: kablolari ve 3.3V beslemeyi kontrol et");
    while (true) {}
  }
  radio.setPayloadSize(sizeof(Message));
  radio.setPALevel(RF24_PA_LOW);
  radio.openWritingPipe(address);
  radio.stopListening();
  Serial.println("verici hazir");
}

void loop() {
  bool button = digitalRead(2);
  if (lastButton == HIGH && button == LOW) {
    send(1);
    delay(30);
  }
  lastButton = button;
  if (millis() - lastHeartbeat >= 1000) {
    lastHeartbeat = millis();
    send(0);
  }
}
