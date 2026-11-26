#include "AX12A.h"

void setup() {
  Serial.begin(115200);
  ax12a.begin(1000000, 2, &Serial1);
  Serial.print("ping ");
  Serial.println(ax12a.ping(1));
  Serial.print("pos ");
  Serial.println(ax12a.readPosition(1));
  ax12a.moveSpeed(1, 300, 400);
  delay(1500);
  Serial.print("moved ");
  Serial.println(ax12a.readPosition(1));
}

void loop() {}
