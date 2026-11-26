// The IRremote library (v4) is installed automatically on first compile.
#include <IRremote.hpp>

const byte IR_PIN = 2;
const byte LED_PINS[3] = {3, 4, 5};
const uint8_t KEY_1 = 0x30;
const uint8_t KEY_2 = 0x18;
const uint8_t KEY_3 = 0x7A;
const uint8_t KEY_POWER = 0xA2;

bool ledOn[3] = {false, false, false};

void applyLeds() {
  for (byte i = 0; i < 3; i++) digitalWrite(LED_PINS[i], ledOn[i] ? HIGH : LOW);
}

void handleCommand(uint8_t command) {
  switch (command) {
    case KEY_1: ledOn[0] = !ledOn[0]; break;
    case KEY_2: ledOn[1] = !ledOn[1]; break;
    case KEY_3: ledOn[2] = !ledOn[2]; break;
    case KEY_POWER: ledOn[0] = ledOn[1] = ledOn[2] = false; break;
    default: return;
  }
  applyLeds();
}

void setup() {
  Serial.begin(115200);
  for (byte i = 0; i < 3; i++) pinMode(LED_PINS[i], OUTPUT);
  IrReceiver.begin(IR_PIN, DISABLE_LED_FEEDBACK);
  Serial.println("ready");
}

void loop() {
  if (!IrReceiver.decode()) return;
  bool repeat = IrReceiver.decodedIRData.flags & IRDATA_FLAGS_IS_REPEAT;
  if (!repeat && IrReceiver.decodedIRData.protocol == NEC) {
    Serial.print("command 0x");
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    handleCommand(IrReceiver.decodedIRData.command);
  }
  IrReceiver.resume();
}
