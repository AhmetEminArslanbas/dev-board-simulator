#include <SPI.h>
#include <SD.h>
#include <SoftwareSerial.h>

const byte SD_CS_PIN = 4;

SoftwareSerial gps(3, 2);
char line[96];
byte lineLength = 0;
unsigned long logged = 0;
bool sdReady = false;

void setup() {
  Serial.begin(9600);
  gps.begin(9600);
  sdReady = SD.begin(SD_CS_PIN);
  Serial.println(sdReady ? "SD OK" : "SD FAIL");
}

bool isWanted() {
  return strncmp(line, "$GPGGA", 6) == 0 || strncmp(line, "$GPRMC", 6) == 0;
}

void logLine() {
  if (!sdReady || !isWanted()) return;
  File file = SD.open("GPS.TXT", FILE_WRITE);
  if (!file) return;
  file.println(line);
  file.close();
  logged++;
  Serial.print("logged ");
  Serial.print(logged);
  Serial.print(": ");
  Serial.println(line);
}

void loop() {
  while (gps.available()) {
    char c = gps.read();
    if (c == '\r') continue;
    if (c == '\n') {
      line[lineLength] = 0;
      lineLength = 0;
      logLine();
    } else if (lineLength < sizeof(line) - 1) {
      line[lineLength++] = c;
    }
  }
}
