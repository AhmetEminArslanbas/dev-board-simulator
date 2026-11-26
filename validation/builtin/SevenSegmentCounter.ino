// Tek haneli 7 segment sayaç 0-9 (ortak katot, a-g -> pin 2-8)
const byte digits[10] = {
  0b0111111, 0b0000110, 0b1011011, 0b1001111, 0b1100110,
  0b1101101, 0b1111101, 0b0000111, 0b1111111, 0b1101111
};

void setup() {
  for (int pin = 2; pin <= 8; pin++) {
    pinMode(pin, OUTPUT);
  }
}

void showDigit(int n) {
  for (int s = 0; s < 7; s++) {
    digitalWrite(2 + s, (digits[n] >> s) & 1);
  }
}

void loop() {
  for (int n = 0; n < 10; n++) {
    showDigit(n);
    delay(1000);
  }
}
