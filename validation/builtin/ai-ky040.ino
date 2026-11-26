const int CLK_PIN = 2;
const int DT_PIN = 3;
const int SW_PIN = 4;

// Standard 4-state Gray-code quadrature transition table
const int8_t QEM[16] = {
   0, -1,  1,  0,
   1,  0,  0, -1,
  -1,  0,  0,  1,
   0,  1, -1,  0
};

volatile long encSteps = 0;
volatile uint8_t prevState = 3;

void onEncoderEdge() {
  uint8_t s = ((uint8_t)digitalRead(CLK_PIN) << 1) | (uint8_t)digitalRead(DT_PIN);
  encSteps += QEM[(prevState << 2) | s];
  prevState = s;
}

long lastDetent = 0;
int lastSwReading = HIGH;
int swState = HIGH;
unsigned long lastDebounceMs = 0;

void setup() {
  Serial.begin(9600);
  pinMode(CLK_PIN, INPUT_PULLUP);
  pinMode(DT_PIN, INPUT_PULLUP);
  pinMode(SW_PIN, INPUT_PULLUP);
  prevState = ((uint8_t)digitalRead(CLK_PIN) << 1) | (uint8_t)digitalRead(DT_PIN);
  attachInterrupt(digitalPinToInterrupt(CLK_PIN), onEncoderEdge, CHANGE);
  attachInterrupt(digitalPinToInterrupt(DT_PIN), onEncoderEdge, CHANGE);
  Serial.println("KY-040 ready");
}

void loop() {
  noInterrupts();
  long steps = encSteps;
  interrupts();

  long detent = steps / 4;
  if (detent != lastDetent) {
    lastDetent = detent;
    Serial.print("Pos: ");
    Serial.println(detent);
  }

  int reading = digitalRead(SW_PIN);
  if (reading != lastSwReading) {
    lastDebounceMs = millis();
    lastSwReading = reading;
  }
  if ((millis() - lastDebounceMs) > 25 && reading != swState) {
    swState = reading;
    if (swState == LOW) {
      Serial.println("SW: PRESSED");
    }
  }
}
