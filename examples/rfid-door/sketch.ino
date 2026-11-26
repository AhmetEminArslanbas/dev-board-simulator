#include <SPI.h>
#include <MFRC522.h>
#include <Servo.h>

const byte SS_PIN = 10;
const byte RST_PIN = 9;
const byte LED_PIN = 7;
const byte SERVO_PIN = 6;
const byte ALLOWED_UID[4] = {0xDE, 0xAD, 0xBE, 0xEF};
const unsigned long OPEN_TIME_MS = 3000;

MFRC522 rfid(SS_PIN, RST_PIN);
Servo door;
bool isOpen = false;
unsigned long openedAt = 0;

void setup() {
  Serial.begin(9600);
  SPI.begin();
  rfid.PCD_Init();
  pinMode(LED_PIN, OUTPUT);
  door.attach(SERVO_PIN);
  door.write(0);
  Serial.println("rfid-door ready");
}

bool isAllowed() {
  if (rfid.uid.size != 4) return false;
  for (byte i = 0; i < 4; i++) {
    if (rfid.uid.uidByte[i] != ALLOWED_UID[i]) return false;
  }
  return true;
}

void printUid() {
  Serial.print("UID:");
  for (byte i = 0; i < rfid.uid.size; i++) {
    Serial.print(rfid.uid.uidByte[i] < 0x10 ? " 0" : " ");
    Serial.print(rfid.uid.uidByte[i], HEX);
  }
  Serial.println();
}

void lockDoor() {
  door.write(0);
  digitalWrite(LED_PIN, LOW);
  isOpen = false;
  Serial.println("DOOR LOCKED");
}

void loop() {
  if (isOpen && millis() - openedAt > OPEN_TIME_MS) lockDoor();
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  printUid();
  if (isAllowed()) {
    door.write(90);
    digitalWrite(LED_PIN, HIGH);
    isOpen = true;
    openedAt = millis();
    Serial.println("ACCESS GRANTED");
  } else {
    Serial.println("ACCESS DENIED");
  }
  rfid.PICC_HaltA();
}
