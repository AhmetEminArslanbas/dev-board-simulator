#include <SoftwareSerial.h>

SoftwareSerial e32(10, 11); // RX = E32 TXD, TX = E32 RXD
const int M0 = 6;
const int M1 = 5;
const int AUX = 4;

void waitAux() {
  while (digitalRead(AUX) == LOW) {}
  delay(5);
}

void printParams(const char* tag) {
  Serial.print(tag);
  while (e32.available()) {
    Serial.print(' ');
    Serial.print(e32.read(), HEX);
  }
  Serial.println();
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
  e32.write(0xC1); e32.write(0xC1); e32.write(0xC1);
  delay(100);
  printParams("PARAMS");
  const uint8_t config[] = {0xC0, 0x00, 0x01, 0x1A, 0x10, 0x44};
  e32.write(config, sizeof(config));
  delay(100);
  e32.write(0xC1); e32.write(0xC1); e32.write(0xC1);
  delay(100);
  printParams("PARAMS2");
  digitalWrite(M0, LOW);
  digitalWrite(M1, LOW);
  delay(100);
  waitAux();
}

void loop() {
  static int n = 0;
  e32.print("PING ");
  e32.println(n++);
  Serial.print("sent ");
  Serial.println(n);
  delay(1500);
}
