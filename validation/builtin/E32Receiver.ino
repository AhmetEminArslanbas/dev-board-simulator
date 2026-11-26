#include <SoftwareSerial.h>

SoftwareSerial e32(10, 11);
const int M0 = 6;
const int M1 = 5;
const int AUX = 4;

void waitAux() {
  while (digitalRead(AUX) == LOW) {}
  delay(5);
}

void setup() {
  Serial.begin(115200);
  e32.begin(9600);
  pinMode(M0, OUTPUT);
  pinMode(M1, OUTPUT);
  pinMode(AUX, INPUT);
  digitalWrite(M0, HIGH);
  digitalWrite(M1, HIGH);
  delay(100);
  waitAux();
  const uint8_t config[] = {0xC0, 0x00, 0x01, 0x1A, 0x10, 0x44};
  e32.write(config, sizeof(config));
  delay(100);
  digitalWrite(M0, LOW);
  digitalWrite(M1, LOW);
  delay(100);
  waitAux();
  Serial.println("receiver ready");
}

void loop() {
  while (e32.available()) Serial.write(e32.read());
}
