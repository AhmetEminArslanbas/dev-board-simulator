import type { PartDoc } from './part-docs';

/** English translation of PART_DOCS; same keys and structure. */
export const PART_DOCS_EN: Record<string, PartDoc> = {
  // --- Boards ---
  'arduino-uno': {
    purpose:
      'The most common ATmega328P-based Arduino development board with 5 V logic levels. With 14 digital pins (6 PWM) and 6 analog inputs (A0–A5), it is the standard foundation for learning and prototyping projects.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Power rail for sensors and modules' },
      { pin: 'GND.1 / GND.2 / GND.3', connect: 'Common circuit ground (0 V)' },
      { pin: '0 (RX) / 1 (TX)', connect: 'USB serial communication (usually left unconnected)' },
      { pin: 'A4 / A5 (or A4.2 / A5.2)', connect: 'I2C bus (SDA / SCL)' },
      { pin: '10 / 11 / 12 / 13', connect: 'Hardware SPI (SS / MOSI / MISO / SCK)' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT); // D13 built-in LED
  Serial.begin(9600);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'Draw at most 20 mA per digital pin (40 mA absolute maximum); do not drive motors or relays directly from a pin.',
      'Logic level is 5 V; pay attention to power and RX voltage limits on 3.3 V modules (ESP-01, SX1276, MFRC522).',
      'D0 and D1 are shared with the USB serial port; avoid connecting other circuits to them when using Serial.',
    ],
  },

  'arduino-nano': {
    purpose:
      'Offers the same ATmega328P microcontroller as the Arduino Uno in a compact breadboard-friendly form factor. In addition to the Uno pins, it provides analog-only inputs A6 and A7.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Module power rails' },
      { pin: 'GND.1 / GND.2', connect: 'Common ground' },
      { pin: 'A4 / A5', connect: 'I2C bus (SDA / SCL)' },
      { pin: '10 / 11 / 12 / 13', connect: 'SPI (SS / MOSI / MISO / SCK)' },
      { pin: 'VIN', connect: '7–12 V external power input' },
    ],
    code: `void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, !digitalRead(13));
  delay(500);
}`,
    caution: [
      'A6 and A7 support analogRead() only; they cannot be used as digital outputs or with INPUT_PULLUP.',
      'The 3.3V output provides limited current (~50 mA); use an external 3.3 V regulator for Wi-Fi or high-current radio modules.',
      'This is a 5 V logic board; always connect LEDs through a 220 Ω series resistor.',
    ],
  },

  'arduino-mega': {
    purpose:
      'A high-capacity Arduino board powered by the ATmega2560 microcontroller. With 54 digital pins, 16 analog inputs (A0–A15), and 4 hardware serial ports (Serial–Serial3), it is well suited for multi-sensor projects.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Module power supplies' },
      { pin: 'GND.1–GND.5', connect: 'Common ground' },
      { pin: '20 (SDA) / 21 (SCL)', connect: 'I2C bus (same as the top SDA/SCL pins)' },
      { pin: '50 / 51 / 52 / 53', connect: 'Hardware SPI (MISO / MOSI / SCK / SS)' },
      { pin: '18 (TX1) / 19 (RX1)', connect: 'Serial1 for GPS, Bluetooth, or SBUS' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial1.begin(9600); // D18 TX1, D19 RX1
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'Unlike the Uno, the I2C pins are D20/D21 and hardware SPI pins are D50–D53.',
      'Uses 5 V logic levels; ensure voltage compatibility with 3.3 V sensors and radios.',
      'Total current across all pins must not exceed 200 mA; power motors and heavy loads from an external supply.',
    ],
  },

  'esp32-devkit': {
    purpose:
      'A dual-core 3.3 V development board with built-in Wi-Fi and Bluetooth/BLE. It offers high processing power, multiple hardware UART/SPI/I2C interfaces, and two built-in DACs (D25, D26).',
    wiring: [
      { pin: '3V3', connect: '3.3 V sensor power' },
      { pin: 'VIN', connect: '5 V USB output or 5 V power input' },
      { pin: 'GND.1 / GND.2', connect: 'Common ground' },
      { pin: 'D21 / D22', connect: 'Default I2C (SDA / SCL)' },
      { pin: 'D5 / D18 / D19 / D23', connect: 'Default VSPI (CS / SCK / MISO / MOSI)' },
    ],
    code: `void setup() {
  pinMode(2, OUTPUT); // D2 built-in LED
  Serial.begin(115200);
}

void loop() {
  digitalWrite(2, !digitalRead(2));
  delay(500);
}`,
    caution: [
      'All GPIO pins operate at 3.3 V and are not 5 V tolerant; use a voltage divider for 5 V sensor outputs.',
      'D34, D35, VP (GPIO36), and VN (GPIO39) are input-only and lack internal pull-up resistors.',
      'If D12 (strapping pin) is HIGH at boot, flash voltage is set to 1.8 V and a real board may fail to boot; D2 and D15 are also strapping pins.',
      'ADC2 pins do not provide reliable readings while Wi-Fi is active; prefer ADC1 (D32–D35, VP, VN) for analog reads.',
    ],
  },

  'esp32-c3-devkit': {
    purpose:
      'A compact 3.3 V RISC-V development board with built-in Wi-Fi and BLE 5.0. Designed for low-power IoT and wireless sensor projects.',
    wiring: [
      { pin: '3V3.1 / 3V3.2', connect: '3.3 V sensor power' },
      { pin: '5V.1 / 5V.2', connect: '5 V USB power rail' },
      { pin: 'GND.1–GND.10', connect: 'Common ground' },
      { pin: 'GPIO8 / GPIO9', connect: 'Default I2C (SDA / SCL)' },
      { pin: 'GPIO4 / GPIO5 / GPIO6 / GPIO7', connect: 'Default SPI (SCK / MISO / MOSI / CS)' },
    ],
    code: `void setup() {
  pinMode(8, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(8, HIGH);
  delay(500);
  digitalWrite(8, LOW);
  delay(500);
}`,
    caution: [
      'GPIO pins use 3.3 V logic levels; do not apply 5 V signals directly.',
      'If GPIO9 (BOOT) is pulled LOW at startup, the board enters download mode and the sketch will not run.',
      'Use ADC1 pins (GPIO0–GPIO4) for analog inputs.',
    ],
  },

  'pi-pico': {
    purpose:
      'A 3.3 V development board based on the dual-core RP2040 microcontroller. Features flexible peripheral routing (UART/I2C/SPI), a 12-bit ADC (GP26–GP28), and PWM support on every GPIO.',
    wiring: [
      { pin: '3V3', connect: '3.3 V sensor power' },
      { pin: 'VBUS / VSYS', connect: '5 V USB rail / system power' },
      { pin: 'GND.1–GND.7 / AGND', connect: 'Common ground / analog ground' },
      { pin: 'GP4 / GP5', connect: 'I2C0 (SDA / SCL)' },
      { pin: 'GP26 / GP27 / GP28', connect: 'Analog inputs (ADC0–ADC2)' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT); // GP25 built-in LED
  Serial.begin(115200);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'All GPIO pins are 3.3 V; do not connect 5 V logic signals directly.',
      'The built-in LED is connected to GP25 and is not broken out to the header pins.',
      'Connecting analog sensor grounds to AGND reduces noise and improves ADC reference accuracy.',
    ],
  },

  // --- Basic ---
  led: {
    purpose:
      'A light-emitting diode that illuminates when current flows in the forward direction. Can be switched on/off as a status indicator via a digital output or dimmed using a PWM pin.',
    wiring: [
      { pin: 'A', connect: 'Digital/PWM pin (e.g., D9) through a 220 Ω resistor' },
      { pin: 'C', connect: 'GND' },
    ],
    code: `const int LED_PIN = 9;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}`,
    caution: [
      'Always use a series current-limiting resistor (typically 220 Ω–330 Ω for 5 V); without one, excessive current will burn out the LED.',
      'Polarized: A (anode, longer leg) connects toward positive, C (cathode, flat edge) toward GND; it will not light if reversed.',
      'Red/yellow LEDs drop ~2.0 V and blue/white LEDs drop ~3.0 V forward voltage; brightness control requires PWM (~) pins.',
    ],
  },

  resistor: {
    purpose:
      'Used to limit current in a circuit, build voltage dividers, or hold input pins at a defined logic level (pull-up / pull-down). Non-polarized.',
    wiring: [
      { pin: '1', connect: 'Source or signal pin (e.g., D9)' },
      { pin: '2', connect: 'Load or reference terminal (e.g., LED A pin)' },
    ],
    code: `// 5V -> 10 kΩ -> A0 -> 10 kΩ -> GND voltage divider (~2.5 V)
void setup() {
  Serial.begin(9600);
}

void loop() {
  float v = analogRead(A0) * (5.0 / 1023.0);
  Serial.println(v, 2);
  delay(500);
}`,
    caution: [
      'Typical values: 220 Ω–330 Ω for LEDs, 10 kΩ for pull-up/pull-down, and 4.7 kΩ for 1-Wire (DS18B20).',
      'Do not connect a very low resistance directly across 5 V–GND: by P = V²/R, below 100 Ω at 5 V will overheat a 0.25 W resistor.',
    ],
  },

  'rgb-led': {
    purpose:
      'Houses three separate red (R), green (G), and blue (B) LEDs in a single package. Mixed using three PWM pins to produce any desired color.',
    wiring: [
      { pin: 'R', connect: '220 Ω resistor → D9 (PWM)' },
      { pin: 'G', connect: '220 Ω resistor → D10 (PWM)' },
      { pin: 'B', connect: '220 Ω resistor → D11 (PWM)' },
      { pin: 'COM', connect: 'GND for common cathode, 5V for common anode' },
    ],
    code: `void setColor(byte r, byte g, byte b) {
  analogWrite(9, r);
  analogWrite(10, g);
  analogWrite(11, b);
}

void setup() {
  pinMode(9, OUTPUT); pinMode(10, OUTPUT); pinMode(11, OUTPUT);
}

void loop() {
  setColor(255, 0, 80); // pink (common cathode)
  delay(1000);
  setColor(0, 180, 255); // cyan
  delay(1000);
}`,
    caution: [
      'Place a separate 220 Ω series resistor on each of the R, G, and B legs instead of a single resistor on COM.',
      'If common anode is selected, connect COM to 5V and invert color values: analogWrite(pin, 255 - value).',
    ],
  },

  'led-bar-graph': {
    purpose:
      'A bar indicator composed of 10 independent LEDs arranged side by side. Used to visualize audio levels, battery percentage, or sensor intensity.',
    wiring: [
      { pin: 'A1–A10', connect: 'D2–D11, each through a separate 220 Ω resistor' },
      { pin: 'C1–C10', connect: 'GND' },
    ],
    code: `const int PINS[10] = {2, 3, 4, 5, 6, 7, 8, 9, 10, 11};

void setup() {
  for (int i = 0; i < 10; i++) pinMode(PINS[i], OUTPUT);
}

void loop() {
  int level = map(analogRead(A0), 0, 1023, 0, 10);
  for (int i = 0; i < 10; i++) digitalWrite(PINS[i], i < level ? HIGH : LOW);
  delay(50);
}`,
    caution: [
      'Each segment is a separate LED; add an individual 220 Ω resistor to every anode/cathode line to stay within current limits.',
      'If all 10 LEDs draw 15 mA simultaneously (~150 mA total), make sure not to exceed the board total pin current limit (200 mA).',
    ],
  },

  neopixel: {
    purpose:
      'A single addressable RGB LED with an integrated WS2812B driver. Receives 24-bit color data over a single data pin (DIN) and forwards data to subsequent LEDs via DOUT.',
    wiring: [
      { pin: 'VDD', connect: '5V' },
      { pin: 'VSS', connect: 'GND' },
      { pin: 'DIN', connect: 'D6 through a 330 Ω–470 Ω resistor' },
      { pin: 'DOUT', connect: 'DIN pin of the next NeoPixel (optional)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel px(1, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  px.begin();
}

void loop() {
  px.setPixelColor(0, px.Color(0, 150, 255));
  px.show();
  delay(500);
}`,
    caution: [
      'The power pins on a single NeoPixel are named VDD and VSS (not VCC/GND).',
      'Timing-sensitive (800 kHz); interrupts are temporarily disabled during px.show().',
      'When chaining many LEDs, each draws ~60 mA at full white; an external 5 V power supply is required.',
    ],
  },

  'neopixel-ring': {
    purpose:
      'A circular ring of addressable WS2812B RGB LEDs. Driven from a single digital pin to build animations, clock dials, or status rings.',
    wiring: [
      { pin: 'VCC', connect: '5V (external 5 V supply for many LEDs)' },
      { pin: 'GND', connect: 'GND (shared with external supply)' },
      { pin: 'DIN', connect: 'D6 through a 330 Ω–470 Ω resistor' },
      { pin: 'DOUT', connect: 'DIN pin of the next ring/strip (optional)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

const int COUNT = 16;
Adafruit_NeoPixel ring(COUNT, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  ring.begin();
  ring.setBrightness(60);
}

void loop() {
  for (int i = 0; i < COUNT; i++) {
    ring.clear();
    ring.setPixelColor(i, ring.Color(255, 80, 0));
    ring.show();
    delay(80);
  }
}`,
    caution: [
      '16 LEDs can draw ~960 mA at full white; lower brightness or use an external 5 V power supply to avoid overloading the Uno 5V pin.',
      'When using an external 5 V supply, place a 1000 µF capacitor across the power rails and share a common GND with the Arduino.',
      'Always connect the data signal to DIN; DOUT is only for daisy-chaining.',
    ],
  },

  'neopixel-matrix': {
    purpose:
      'An addressable WS2812B LED matrix or strip arranged in rows and columns. Driven over a single data line for pixel graphics, scrolling text, and color effects.',
    wiring: [
      { pin: 'VCC', connect: 'External 5 V power supply (or 5V at low brightness)' },
      { pin: 'GND', connect: 'GND (shared between Arduino and power supply)' },
      { pin: 'DIN', connect: 'D6 through a 330 Ω–470 Ω resistor' },
      { pin: 'DOUT', connect: 'DIN pin of the next matrix (optional)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

const int W = 8, H = 8;
Adafruit_NeoPixel mat(W * H, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  mat.begin();
  mat.setBrightness(40);
}

void loop() {
  mat.clear();
  mat.setPixelColor(3 * W + 3, mat.Color(0, 255, 100));
  mat.show();
  delay(500);
}`,
    caution: [
      'An 8×8 (64 LED) matrix can draw ~3.8 A at full white; always use an external 5 V supply and limit brightness.',
      'Depending on the "Layout" setting (progressive / serpentine) in part properties, column order may reverse on odd rows.',
      'Each pixel uses 3 bytes of Uno SRAM; watch memory limits on large matrices.',
    ],
  },

  breadboard: {
    purpose:
      'An 830-tie-point solderless prototyping board. Groups of 5 holes in the center columns are connected vertically (a–e and f–j), while top and bottom power rails run horizontally.',
    wiring: [
      { pin: 'tp1–tp50 / bp1–bp50 (+)', connect: 'Red power rail (5V or 3.3V)' },
      { pin: 'tn1–tn50 / bn1–bn50 (−)', connect: 'Blue ground rail (GND)' },
      { pin: 'a1–e63 / f1–j63', connect: 'The 5 holes in the same column number are internally connected' },
    ],
    code: `// Breadboard is a passive prototyping board and requires no code.
// Example: connect 5V -> tp1 and GND -> tn1 to power components from the rails.
void setup() {}
void loop() {}`,
    caution: [
      'The center trench electrically separates the a–e and f–j halves; straddle ICs and pushbuttons across this gap.',
      'Top (+/−) and bottom (+/−) power rails are not connected automatically; bridge them with jumper wires if using both.',
      'Do not route high-current motor lines (1 A+) through breadboard rails.',
    ],
  },

  battery: {
    purpose:
      'An adjustable external DC power source (0–48 V) for motor drivers, servos, and high-current loads. Provides a separate power rail without overloading the Arduino regulator.',
    wiring: [
      { pin: '+', connect: 'Motor driver VMOT / 12V / VIN or servo V+ input' },
      { pin: '-', connect: 'Driver GND and Arduino GND (common ground)' },
    ],
    code: `// An external battery is not controlled directly by code;
// it connects to the power input of L298N, A4988, or a motor shield.
void setup() {}
void loop() {}`,
    caution: [
      'Always connect the battery negative (−) terminal to Arduino GND; control signals will not work without a common ground.',
      'Set the voltage within the connected part rating: SG90 servo 5–6 V, AX-12A 9–12 V, A4988 VMOT 8–35 V.',
      'Never connect a battery above 5 V directly to the Arduino 5V pin or to 3.3 V modules.',
    ],
  },

  // --- Input ---
  pushbutton: {
    purpose:
      'A momentary tactile switch that connects its two sides while held down. Used for user input, menu navigation, or interrupt triggering.',
    wiring: [
      { pin: '1.l (or 1.r)', connect: 'D2 (with INPUT_PULLUP)' },
      { pin: '2.l (or 2.r)', connect: 'GND' },
    ],
    code: `const int BTN = 2;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  if (digitalRead(BTN) == LOW) {
    Serial.println("Pressed");
    delay(200); // simple debounce
  }
}`,
    caution: [
      '1.l–1.r are permanently connected together, and 2.l–2.r are permanently connected together; wire the circuit between side 1 and side 2.',
      'Without INPUT_PULLUP, the pin floats and reads random values; alternatively, add an external 10 kΩ pull-down resistor.',
      'Mechanical contact bounce can trigger multiple presses from a single click; apply 20–50 ms of software debouncing.',
    ],
  },

  potentiometer: {
    purpose:
      'A variable resistor whose center wiper (SIG) outputs a continuously adjustable analog voltage between 0 and VCC as it is turned. Used for speed, brightness, angle, or threshold control.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'SIG', connect: 'A0' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // 0..1023
  int pct = map(raw, 0, 1023, 0, 100);
  Serial.println(pct);
  delay(100);
}`,
    caution: [
      'SIG (center pin) must connect to an analog input pin (A0–A5); swapping VCC and GND simply reverses the rotation direction.',
      'Very low-resistance potentiometers (e.g., <500 Ω) draw unnecessary current; 10 kΩ is standard and ideal.',
    ],
  },

  'ky-040': {
    purpose:
      'An incremental rotary encoder with continuous rotation that reports direction and step count via quadrature square-wave signals (CLK, DT). Also includes a built-in push switch (SW).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CLK', connect: 'D2' },
      { pin: 'DT', connect: 'D3' },
      { pin: 'SW', connect: 'D4' },
    ],
    code: `const int CLK = 2, DT = 3, SW = 4;
int lastClk = HIGH, pos = 0;

void setup() {
  pinMode(CLK, INPUT); pinMode(DT, INPUT); pinMode(SW, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int clk = digitalRead(CLK);
  if (clk != lastClk && clk == LOW) {
    pos += (digitalRead(DT) != clk) ? 1 : -1;
    Serial.println(pos);
  }
  lastClk = clk;
}`,
    caution: [
      'The onboard 10 kΩ pull-up resistors are tied to VCC; if VCC is unconnected, CLK, DT, and SW will float.',
      'To avoid missing steps during fast rotation, connect CLK to an external interrupt pin (D2 or D3 on Uno).',
      'Mechanical contacts can bounce; avoid long delay() calls inside loop().',
    ],
  },

  'analog-joystick': {
    purpose:
      'A control module combining two 10 kΩ potentiometers (horizontal HORZ, vertical VERT) and a center pushbutton (SEL). Used for robot steering and menu navigation.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'HORZ', connect: 'A0' },
      { pin: 'VERT', connect: 'A1' },
      { pin: 'SEL', connect: 'D2 (INPUT_PULLUP)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(A0); // center ~512
  int y = analogRead(A1);
  bool btn = digitalRead(2) == LOW;
  Serial.print(x); Serial.print(","); Serial.print(y);
  Serial.print(" BTN="); Serial.println(btn);
  delay(150);
}`,
    caution: [
      'The SEL button has no onboard pull-up resistor; always use pinMode(2, INPUT_PULLUP) and read LOW when pressed.',
      'Center position may not be exactly 512; include a small deadzone in code around 490–535.',
    ],
  },

  'membrane-keypad': {
    purpose:
      'A 16-key matrix keypad with 4 rows (R1–R4) and 4 columns (C1–C4). Scanned with 8 digital pins for PIN entry, calculators, and menu selection.',
    wiring: [
      { pin: 'R1 / R2 / R3 / R4', connect: 'D9 / D8 / D7 / D6' },
      { pin: 'C1 / C2 / C3 / C4', connect: 'D5 / D4 / D3 / D2' },
    ],
    code: `#include <Keypad.h>

const byte ROWS = 4, COLS = 4;
char keys[ROWS][COLS] = {
  {'1','2','3','A'}, {'4','5','6','B'},
  {'7','8','9','C'}, {'*','0','#','D'}
};
byte rowPins[ROWS] = {9, 8, 7, 6};
byte colPins[COLS] = {5, 4, 3, 2};
Keypad kp(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

void setup() { Serial.begin(9600); }

void loop() {
  char k = kp.getKey();
  if (k) Serial.println(k);
}`,
    caution: [
      'Because the matrix has no diodes, pressing 3 corner keys simultaneously can cause ghosting.',
      'Avoid assigning D0 and D1 to the keypad so they do not conflict with Serial.',
    ],
  },

  'ir-remote': {
    purpose:
      'A 21-button infrared remote that transmits 38 kHz NEC protocol commands. It has no wires; clicking buttons sends signals to an IR receiver (ir-receiver) within an 8 m range.',
    wiring: [],
    code: `// The remote has no wires; add an IR receiver (ir-receiver) to the circuit to read signals.
#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(2, ENABLE_LED_FEEDBACK);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
}`,
    caution: [
      'Does not work on its own; a powered IR receiver (ir-receiver) module must be present in the circuit.',
      'Holding a button down transmits an NEC repeat code every 108 ms.',
    ],
  },

  'slide-switch': {
    purpose:
      'A two-position latching SPDT switch that slides its common pin (2) to connect either pin 1 or pin 3. Used for mode selection and power or signal routing.',
    wiring: [
      { pin: '2', connect: 'D2 (common pin with INPUT_PULLUP)' },
      { pin: '1', connect: 'GND (LOW in position 0)' },
      { pin: '3', connect: 'Unconnected (or alternate signal path)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  Serial.println(digitalRead(2) == LOW ? "LEFT (1)" : "RIGHT (3)");
  delay(250);
}`,
    caution: [
      'The center pin (2) is the common terminal; pins 1 and 3 are never connected directly to each other.',
      'Connecting pin 1 to 5V and pin 3 to GND turns pin 2 into a direct HIGH/LOW selector without shorting during switching (break-before-make).',
    ],
  },

  'dip-switch-8': {
    purpose:
      'Contains 8 independent on/off switches in a single package. Used to select device addresses, mode bits, or binary configuration settings.',
    wiring: [
      { pin: '1a–8a', connect: 'D2–D9 (with INPUT_PULLUP)' },
      { pin: '1b–8b', connect: 'GND' },
    ],
    code: `void setup() {
  for (int p = 2; p <= 9; p++) pinMode(p, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  byte mask = 0;
  for (int i = 0; i < 8; i++)
    if (digitalRead(2 + i) == LOW) mask |= (1 << i);
  Serial.println(mask, BIN);
  delay(300);
}`,
    caution: [
      'Switch n only connects terminals na and nb; all 8 switches are independent.',
      'With INPUT_PULLUP, the ON position reads LOW; without pull-ups, open switch pins float.',
    ],
  },

  // --- Sensors ---
  'hc-sr04': {
    purpose:
      'A non-contact ultrasonic distance sensor measuring 2–400 cm using 40 kHz sound waves. After triggering TRIG, the duration that ECHO stays HIGH corresponds to the distance.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'TRIG', connect: 'D9' },
      { pin: 'ECHO', connect: 'D10' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `const int TRIG = 9, ECHO = 10;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);
  Serial.print(us * 0.0343 / 2.0); Serial.println(" cm");
  delay(100);
}`,
    caution: [
      'A standard HC-SR04 requires 5 V power and will not work reliably at 3.3 V.',
      'The ECHO output is 5 V; use a 1 kΩ + 2 kΩ voltage divider when connecting to an ESP32 or Pi Pico.',
      'Wait at least 60 ms between measurements and pass a timeout (e.g., 30000 µs) to pulseIn().',
    ],
  },

  pir: {
    purpose:
      'A passive infrared (HC-SR501) motion sensor. When heat or motion is detected in its field of view, it drives the OUT pin HIGH for the configured hold time.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'OUT', connect: 'D2' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, digitalRead(2));
}`,
    caution: [
      'Power supply must be 5 V (at least 4.5 V); however, the OUT signal is 3.3 V and reads as HIGH on both 5 V and 3.3 V boards.',
      'Real hardware requires a 30–60 s warm-up period after power-on to calibrate to the ambient environment.',
    ],
  },

  dht22: {
    purpose:
      'A high-precision digital sensor measuring −40..80 °C temperature and 0..100% relative humidity. Communicates over a single data wire using a custom-timed 40-bit protocol.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'SDA', connect: 'D2 (10 kΩ pull-up to VCC recommended)' },
      { pin: 'NC', connect: 'Leave unconnected' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <DHT.h>

DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) {
    Serial.print(t); Serial.print(" C  ");
    Serial.print(h); Serial.println(" %");
  }
  delay(2000);
}`,
    caution: [
      'The data pin is labeled SDA, but it is not I2C; connect it to any digital pin.',
      'Add a 4.7 kΩ–10 kΩ pull-up resistor between SDA and VCC; without a pull-up, sensor responses cannot be read.',
      'Wait at least 2 seconds between readings; polling faster returns NaN.',
    ],
  },

  dht11: {
    purpose:
      'An economical digital sensor measuring 0..50 °C temperature and 20..90% relative humidity. Uses the same single-wire protocol as the DHT22, but with 1 °C / 1% resolution.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'SDA', connect: 'D2 (10 kΩ pull-up to VCC recommended)' },
      { pin: 'NC', connect: 'Leave unconnected' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <DHT.h>

DHT dht(2, DHT11);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) {
    Serial.print(t); Serial.print(" C  ");
    Serial.print(h); Serial.println(" %");
  }
  delay(1500);
}`,
    caution: [
      'The data pin is labeled SDA, but it is not I2C; connect it to a regular digital pin.',
      'Add a 4.7 kΩ–10 kΩ pull-up resistor between SDA and VCC.',
      'Read at intervals of at least 1 second and specify DHT11 as the sensor type in code.',
    ],
  },

  ds18b20: {
    purpose:
      'A 1-Wire digital temperature sensor measuring −55..125 °C with up to 0.0625 °C resolution. Each sensor has a unique 64-bit address, allowing multiple sensors to share the same bus.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'DQ', connect: 'D2 + 4.7 kΩ pull-up resistor to VCC' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <OneWire.h>
#include <DallasTemperature.h>

OneWire oneWire(2);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
}

void loop() {
  sensors.requestTemperatures();
  Serial.println(sensors.getTempCByIndex(0));
  delay(1000);
}`,
    caution: [
      'Always connect a 4.7 kΩ pull-up resistor between DQ and VCC; the bus is open-drain and will not communicate without it.',
      'A reading of 85 °C is the power-on default before the first conversion completes; −127 °C indicates a wiring or pull-up error.',
    ],
  },

  ldr: {
    purpose:
      'A photoresistor (LDR) and LM393 comparator module that measures ambient light intensity (lux). AO provides a continuous analog output, while DO provides a digital output based on the trimpot threshold.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (optional threshold output)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int ao = analogRead(A0); // increases in the dark
  int karanlik = digitalRead(2);
  Serial.print("AO="); Serial.print(ao);
  Serial.print(" DO="); Serial.println(karanlik);
  delay(200);
}`,
    caution: [
      'On this module, the 10 kΩ resistor is between VCC and AO and the LDR is between AO and GND; therefore AO decreases in bright light and increases in darkness.',
      'The DO threshold is adjusted using the trimpot slider in part properties.',
    ],
  },

  ntc: {
    purpose:
      'A 10 kΩ (B=3950) NTC thermistor module whose resistance decreases as temperature rises. Forms a voltage divider with an onboard 10 kΩ series resistor to output an analog voltage on OUT.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'OUT', connect: 'A0' },
    ],
    code: `const float BETA = 3950.0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0);
  float c = 1.0 / (log(1.0 / (1023.0 / raw - 1.0)) / BETA + 1.0 / 298.15) - 273.15;
  Serial.print(c, 1); Serial.println(" C");
  delay(500);
}`,
    caution: [
      'NTC thermistors are non-linear; use the Beta (Steinhart-Hart) equation instead of scaling analogRead() linearly to degrees.',
      'If raw is 0 or 1023, the logarithm is undefined; adding bounds checking is recommended.',
    ],
  },

  mpu6050: {
    purpose:
      'A 6-axis I2C IMU (GY-521) module combining a 3-axis accelerometer, 3-axis gyroscope, and onboard temperature sensor. Used in balancing robots, drones, and tilt measurement.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'AD0', connect: 'Unconnected/GND: 0x68, VCC: 0x69 (optional)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_MPU6050.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(9600);
  if (!mpu.begin()) { Serial.println("MPU6050 not found"); while (1); }
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.print(a.acceleration.x); Serial.print(", ");
  Serial.println(g.gyro.z);
  delay(200);
}`,
    caution: [
      'The default I2C address is 0x68, the same as the DS3231 RTC; when using both together, pull MPU6050 AD0 HIGH to select 0x69.',
      'The MPU6050 starts in sleep mode; if writing raw Wire code, write 0 to register 0x6B (PWR_MGMT_1) to wake it up.',
    ],
  },

  bmp280: {
    purpose:
      'A high-precision Bosch I2C barometric pressure (300–1100 hPa) and temperature sensor. Used for altitude estimation and weather stations.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (5V on modules with a regulator)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SDO', connect: 'GND: 0x76, VCC: 0x77 (optional)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_BMP280.h>

Adafruit_BMP280 bmp;

void setup() {
  Serial.begin(9600);
  if (!bmp.begin(0x76)) { Serial.println("BMP280 not found"); while (1); }
}

void loop() {
  Serial.print(bmp.readTemperature()); Serial.print(" C  ");
  Serial.print(bmp.readPressure() / 100.0); Serial.println(" hPa");
  delay(1000);
}`,
    caution: [
      'Adafruit_BMP280 defaults to 0x77; if the module is at 0x76, specify bmp.begin(0x76).',
      'BMP280 does not measure humidity (chip ID 0x58); use BME280 for humidity sensing.',
      'In I2C mode, leave the CSB pin unconnected or tied to VCC.',
    ],
  },

  bme280: {
    purpose:
      'A Bosch I2C environmental sensor that measures temperature, barometric pressure, and relative humidity on a single chip. Widely used in weather stations and indoor monitoring.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (5V on modules with a regulator)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SDO', connect: 'GND: 0x76, VCC: 0x77 (optional)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;

void setup() {
  Serial.begin(9600);
  if (!bme.begin(0x76)) { Serial.println("BME280 not found"); while (1); }
}

void loop() {
  Serial.print(bme.readTemperature()); Serial.print(" C  ");
  Serial.print(bme.readHumidity()); Serial.print(" %  ");
  Serial.print(bme.readPressure() / 100.0); Serial.println(" hPa");
  delay(1000);
}`,
    caution: [
      'Adafruit_BME280 defaults to 0x77; the simulator and most breakout boards use 0x76, so call bme.begin(0x76).',
      'The BME280 chip operates at 3.3 V; do not power a bare module without a regulator from 5 V.',
    ],
  },

  ds3231: {
    purpose:
      'A high-accuracy, temperature-compensated I2C real-time clock (RTC) module. Keeps date and time across power loss via battery backup, and provides two programmable alarms and an SQW output.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SQW', connect: 'D2 (for alarm/1 Hz interrupt, optional)' },
    ],
    code: `#include <Wire.h>
#include <RTClib.h>

RTC_DS3231 rtc;

void setup() {
  Serial.begin(9600);
  if (!rtc.begin()) { Serial.println("DS3231 not found"); while (1); }
}

void loop() {
  DateTime now = rtc.now();
  Serial.print(now.hour()); Serial.print(":");
  Serial.print(now.minute()); Serial.print(":");
  Serial.println(now.second());
  delay(1000);
}`,
    caution: [
      'The I2C address is fixed at 0x68; when sharing the bus with an MPU6050 or ITG3200, pull their AD0 pin HIGH (0x69).',
      'The SQW output is open-drain; enable INPUT_PULLUP when using it as an interrupt.',
    ],
  },

  ads1115: {
    purpose:
      'A 4-channel (A0–A3), 16-bit I2C analog-to-digital converter with a programmable gain amplifier (PGA). Provides much higher precision and differential voltage measurement than the Arduino 10-bit ADC.',
    wiring: [
      { pin: 'VDD', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'A0–A3', connect: 'Analog signals to measure (0..VDD)' },
      { pin: 'ADDR', connect: 'GND: 0x48, VDD: 0x49, SDA: 0x4A, SCL: 0x4B' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_ADS1X15.h>

Adafruit_ADS1115 ads;

void setup() {
  Serial.begin(9600);
  ads.begin(0x48);
}

void loop() {
  int16_t raw = ads.readADC_SingleEnded(0);
  Serial.print(ads.computeVolts(raw), 4); Serial.println(" V");
  delay(500);
}`,
    caution: [
      'Never apply voltages above VDD + 0.3 V or below −0.3 V to A0–A3; a 5 V signal cannot be applied when VDD is 3.3 V.',
      'The power pin is named VDD; the ALRT pin is open-drain and requires a pull-up if used.',
    ],
  },

  hmc5883l: {
    purpose:
      'A GY-271 I2C 3-axis magnetometer module that measures magnetic fields to determine compass heading. Used for robot navigation and orientation tracking.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (5V on boards with a regulator)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'DRDY', connect: 'Data-ready output (optional)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_HMC5883_U.h>

Adafruit_HMC5883_Unified mag(12345);

void setup() {
  Serial.begin(9600);
  if (!mag.begin()) { Serial.println("HMC5883L not found"); while (1); }
}

void loop() {
  sensors_event_t e;
  mag.getEvent(&e);
  float deg = atan2(e.magnetic.y, e.magnetic.x) * 180.0 / PI;
  if (deg < 0) deg += 360;
  Serial.println(deg);
  delay(300);
}`,
    caution: [
      'The I2C address is fixed at 0x1E (common QMC5883L clones use 0x0D; this module is a genuine 0x1E HMC5883L).',
      'Motors, speakers, and high-current wires distort magnetic fields; mount it away from them in real circuits.',
    ],
  },

  adxl345: {
    purpose:
      'A GY-291 I2C 3-axis accelerometer measuring linear acceleration and tilt from ±2g to ±16g. Used for free-fall, impact, and tilt detection.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (5V on modules with a regulator)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'CS', connect: 'VCC (for I2C mode)' },
      { pin: 'SDO', connect: 'GND: 0x53, VCC: 0x1D (optional)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_ADXL345_U.h>

Adafruit_ADXL345_Unified accel(12345);

void setup() {
  Serial.begin(9600);
  if (!accel.begin()) { Serial.println("ADXL345 not found"); while (1); }
}

void loop() {
  sensors_event_t e;
  accel.getEvent(&e);
  Serial.print(e.acceleration.x); Serial.print(", ");
  Serial.println(e.acceleration.z);
  delay(200);
}`,
    caution: [
      'For I2C operation, CS must be HIGH (VCC) or left unconnected; pulling it to GND switches to SPI mode.',
      'The default I2C address is 0x53 when SDO is LOW/unconnected, and 0x1D when HIGH.',
      'Starts in standby mode; when using raw Wire calls, write 0x08 to POWER_CTL (0x2D) to start measurement.',
    ],
  },

  itg3200: {
    purpose:
      'A 16-bit I2C digital gyroscope measuring 3-axis angular velocity (°/s) and die temperature. Used for rotation rate tracking and balance control systems.',
    wiring: [
      { pin: 'VCC', connect: '3.3V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'AD0', connect: 'GND: 0x68, VCC: 0x69 (optional)' },
    ],
    code: `#include <Wire.h>
const byte ADDR = 0x68;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  Wire.beginTransmission(ADDR);
  Wire.write(0x16); Wire.write(0x18); // +/-2000 deg/s
  Wire.endTransmission();
}

void loop() {
  Wire.beginTransmission(ADDR);
  Wire.write(0x1D);
  Wire.endTransmission(false);
  Wire.requestFrom(ADDR, (byte)6);
  int16_t gx = (Wire.read() << 8) | Wire.read();
  Serial.println(gx / 14.375);
  delay(200);
}`,
    caution: [
      'Operates at 3.3 V power and logic; do not apply 5 V without an external regulator.',
      'The default address is 0x68; pull AD0 HIGH to switch to 0x69 and avoid conflicts with a DS3231 or MPU6050.',
    ],
  },

  tcs34725: {
    purpose:
      'An I2C color sensor with IR-filtered photodiodes that reads red, green, blue (RGB), and clear light components of objects. Used for color sorting and line/marker recognition.',
    wiring: [
      { pin: 'VIN', connect: '5V (or 3.3 V on the 3V3 pin)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'LED', connect: 'Unconnected (on) or digital pin (pull to GND to turn off)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_TCS34725.h>

Adafruit_TCS34725 tcs(TCS34725_INTEGRATIONTIME_50MS, TCS34725_GAIN_4X);

void setup() {
  Serial.begin(9600);
  if (!tcs.begin()) { Serial.println("TCS34725 not found"); while (1); }
}

void loop() {
  uint16_t r, g, b, c;
  tcs.getRawData(&r, &g, &b, &c);
  Serial.print(r); Serial.print(","); Serial.print(g); Serial.print(","); Serial.println(b);
  delay(300);
}`,
    caution: [
      'The I2C address is fixed at 0x29; connecting multiple TCS34725 sensors on the same bus requires an I2C multiplexer (TCA9548A).',
      'Power the module via either VIN (5 V) or 3V3 (3.3 V); do not connect different power sources to both at the same time.',
    ],
  },

  ms5611: {
    purpose:
      'A very high-resolution GY-63 I2C barometer and temperature sensor with a 24-bit ADC (~10 cm altitude resolution). Used in UAVs, model rockets, and precision altimeters.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (5V on GY-63 board)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'PS', connect: 'VCC (I2C mode)' },
      { pin: 'CSB', connect: 'GND/unconnected: 0x77, VCC: 0x76' },
    ],
    code: `#include <Wire.h>
#include <MS5611.h>

MS5611 ms(0x77);

void setup() {
  Serial.begin(9600);
  Wire.begin();
  ms.begin();
}

void loop() {
  ms.read();
  Serial.print(ms.getTemperature()); Serial.print(" C  ");
  Serial.print(ms.getPressure()); Serial.println(" hPa");
  delay(500);
}`,
    caution: [
      'The CSB pin logic is inverted compared to the BMP280: when CSB is LOW/unconnected the address is 0x77, and when HIGH (VCC) it is 0x76.',
      'On a real GY-63 board, keep the PS pin HIGH (VCC) to select I2C mode.',
    ],
  },

  ms5837: {
    purpose:
      'A waterproof, high-resolution I2C underwater pressure and temperature sensor rated up to 30 bar (approx. 300 m depth). Used for depth measurement in ROVs and underwater vehicles.',
    wiring: [
      { pin: 'VCC', connect: '3.3V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <MS5837.h>

MS5837 sensor;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  sensor.init();
  sensor.setModel(MS5837::MS5837_30BA);
}

void loop() {
  sensor.read();
  Serial.print(sensor.pressure()); Serial.print(" mbar  ");
  Serial.print(sensor.depth()); Serial.println(" m");
  delay(500);
}`,
    caution: [
      'The MS5837 chip operates at 3.3 V; use an I2C level shifter when interfacing with a 5 V Arduino.',
      'The I2C address is fixed at 0x76; it will conflict if a BMP280/BME280 at 0x76 is on the same bus.',
    ],
  },

  'tf-luna': {
    purpose:
      'A single-point Time-of-Flight (ToF) LiDAR sensor measuring distance accurately from 20 cm to 8 m. In this simulator, it operates in I2C mode (default address 0x10).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'CFG', connect: 'GND (selects I2C mode)' },
    ],
    code: `#include <Wire.h>
#include <TFLI2C.h>

TFLI2C tfl;
int16_t dist;

void setup() {
  Serial.begin(9600);
  Wire.begin();
}

void loop() {
  if (tfl.getData(dist, 0x10)) {
    Serial.print(dist); Serial.println(" cm");
  }
  delay(100);
}`,
    caution: [
      'Requires 5 V power (minimum 3.7 V); on the real sensor, the I2C lines use 3.3 V logic.',
      'On a real TF-Luna, pin 5 (CFG) must be connected to GND to enable I2C mode.',
      'The default I2C address is 0x10 (configurable in the range 0x08–0x77).',
    ],
  },

  'qtr-8rc': {
    purpose:
      'A digital line-following sensor array with 8 IR emitter-receiver pairs. Measures capacitor discharge time (RC timing) to determine white/black surface reflectance.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: '1–8', connect: 'D2–D9 (digital pins)' },
      { pin: 'LEDON', connect: 'Unconnected (always on) or D10 (IR LED control)' },
    ],
    code: `#include <QTRSensors.h>

QTRSensors qtr;
uint16_t values[8];

void setup() {
  Serial.begin(9600);
  qtr.setTypeRC();
  qtr.setSensorPins((const uint8_t[]){2, 3, 4, 5, 6, 7, 8, 9}, 8);
}

void loop() {
  qtr.read(values);
  Serial.println(values[0]); // high value = black
  delay(100);
}`,
    caution: [
      'Does not require analog inputs; works on any digital pin, briefly switching each pin from OUTPUT to INPUT during reading.',
      'If LEDON is pulled to GND, the IR LEDs turn off and all sensors read black.',
    ],
  },

  'qtr-8a': {
    purpose:
      'An analog line-following array with 8 IR reflectance sensors. Each sensor outputs a continuous analog voltage (0–VCC) that increases as the surface gets darker.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: '1–6 (or 1–8)', connect: 'A0–A5 (8 channels A0–A7 on Mega/Nano)' },
      { pin: 'LEDON', connect: 'Unconnected (always on) or digital pin' },
    ],
    code: `#include <QTRSensors.h>

QTRSensors qtr;
uint16_t values[6];

void setup() {
  Serial.begin(9600);
  qtr.setTypeAnalog();
  qtr.setSensorPins((const uint8_t[]){A0, A1, A2, A3, A4, A5}, 6);
}

void loop() {
  qtr.read(values);
  Serial.println(values[0]);
  delay(100);
}`,
    caution: [
      'Arduino Uno only has 6 analog inputs (A0–A5); reading all 8 sensors requires a Nano, Mega, or an analog multiplexer.',
      'Pulling LEDON to GND turns off the IR emitters.',
    ],
  },

  hx711: {
    purpose:
      'A load-cell amplifier that boosts microvolt-level signals from a load cell and converts them into 24-bit digital data. Used in precision scales and force measurement.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DT', connect: 'D3 (data output)' },
      { pin: 'SCK', connect: 'D2 (clock input)' },
    ],
    code: `#include <HX711.h>

HX711 scale;

void setup() {
  Serial.begin(9600);
  scale.begin(3, 2); // DT=3, SCK=2
  scale.set_scale(420.0);
  scale.tare();
}

void loop() {
  if (scale.is_ready()) {
    Serial.print(scale.get_units(5), 1); Serial.println(" g");
  }
  delay(200);
}`,
    caution: [
      'DT and SCK are neither standard SPI nor I2C; connect them to regular digital pins.',
      'Holding SCK HIGH for longer than 60 µs puts the HX711 into power-down mode.',
      'For accurate gram readings, match the calibration factor (set_scale) to the part property and call tare() at startup.',
    ],
  },

  'ir-receiver': {
    purpose:
      'A TSOP-style receiver module that demodulates 38 kHz infrared remote signals into digital pulses (DAT). Enables remote control together with an IR remote (ir-remote).',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DAT', connect: 'D2' },
    ],
    code: `#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(2, ENABLE_LED_FEEDBACK);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
}`,
    caution: [
      'The DAT output idles HIGH and is pulled LOW when a signal arrives (active-low).',
      'In IRremote v4+, always call IrReceiver.resume() after each decoded reading.',
      'Because IRremote uses a hardware timer (Timer2), it can conflict with PWM on D3/D11 or tone() on Uno.',
    ],
  },

  'gas-sensor': {
    purpose:
      'An MQ-2 gas sensor module that detects LPG, methane, smoke, and flammable gas concentration (ppm). AOUT provides a continuous analog reading, while DOUT triggers a digital alarm when the threshold is exceeded.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AOUT', connect: 'A0' },
      { pin: 'DOUT', connect: 'D2 (optional, LOW when gas detected)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int val = analogRead(A0);
  bool alarm = digitalRead(2) == LOW;
  Serial.print("AOUT="); Serial.print(val);
  Serial.print(" ALARM="); Serial.println(alarm);
  delay(300);
}`,
    caution: [
      'The onboard heater draws ~150 mA at 5 V; real hardware needs several minutes of warm-up for accurate readings.',
      'When gas concentration exceeds the trimpot threshold, the LM393 comparator pulls DOUT LOW.',
      'The pin names are AOUT and DOUT (not AO/DO).',
    ],
  },

  'soil-moisture': {
    purpose:
      'A probe-based sensor module that measures soil moisture via conductivity. Used in automated irrigation systems with AO for percentage readings and DO for dry/wet threshold control.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (optional)' },
    ],
    code: `void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // dry ~1000, wet ~300
  int nem = constrain(map(raw, 1000, 300, 0, 100), 0, 100);
  Serial.print("Moisture: %"); Serial.println(nem);
  delay(500);
}`,
    caution: [
      'The resistive probe outputs a high analog value (~1000) in dry soil and a low value (~300) in wet soil.',
      'In real circuits, powering VCC from a digital pin only during measurements helps prevent electrolysis and corrosion.',
    ],
  },

  'rain-sensor': {
    purpose:
      'A rain-sensing plate whose resistance drops when water droplets fall on it, paired with an LM393 comparator board. Used for rain alarms, smart windows, or awning automation.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (LOW when wet)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // dry ~1000, wet ~290
  bool yagmur = digitalRead(2) == LOW;
  Serial.print("AO="); Serial.print(raw);
  Serial.print(" Rain="); Serial.println(yagmur);
  delay(300);
}`,
    caution: [
      'When the plate is dry, AO is high (~0.98 VCC), dropping as it gets wet (~0.28 VCC); DO goes LOW when rain is detected.',
      'Continuous power outdoors oxidizes the plate traces; intermittent measurement extends its lifespan.',
    ],
  },

  'sound-sensor': {
    purpose:
      'A KY-038 style sound level module with an electret microphone and LM393 comparator. Used for clap-activated lights or ambient noise detection.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AOUT', connect: 'A0' },
      { pin: 'DOUT', connect: 'D2 (HIGH above threshold)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int lvl = analogRead(A0);
  bool sesVar = digitalRead(2) == HIGH;
  Serial.print("AOUT="); Serial.print(lvl);
  Serial.print(" DOUT="); Serial.println(sesVar);
  delay(100);
}`,
    caution: [
      'This module does not record audio waveforms; it reports sound intensity envelope and threshold crossings.',
      'DOUT goes HIGH when the sound level exceeds the threshold; the pin names are AOUT and DOUT.',
    ],
  },

  mfrc522: {
    purpose:
      'A 13.56 MHz SPI MIFARE RFID reader/writer module capable of reading card/tag UIDs and writing block data. Used in access control and attendance systems.',
    wiring: [
      { pin: '3.3V', connect: '3.3V (strictly not 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'D10 (SPI SS/CS)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
      { pin: 'RST', connect: 'D9' },
    ],
    code: `#include <SPI.h>
#include <MFRC522.h>

MFRC522 rfid(10, 9); // SS=10, RST=9

void setup() {
  Serial.begin(9600);
  SPI.begin();
  rfid.PCD_Init();
}

void loop() {
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  for (byte i = 0; i < rfid.uid.size; i++) {
    Serial.print(rfid.uid.uidByte[i], HEX); Serial.print(" ");
  }
  Serial.println();
  rfid.PICC_HaltA();
}`,
    caution: [
      'The power pin is 3.3V (maximum 3.6 V); connecting it to 5V will destroy a real module.',
      'The SDA pin on this module is not I2C; it is the SPI chip select (SS/CS) pin.',
      'To test, add an RFID card (rfid-card) to the circuit and click the card to bring it near the reader.',
    ],
  },

  'rfid-card': {
    purpose:
      'A contactless 13.56 MHz MIFARE Classic 1K smart card that communicates with the MFRC522 reader. Has no wires; click it or use the properties panel to tap it against the reader.',
    wiring: [],
    code: `// An RFID card has no pins; it is read using MFRC522 reader code.
// A 4-byte hex UID (e.g., DEADBEEF) can be set in the card properties.
void setup() {}
void loop() {}`,
    caution: [
      'A powered MFRC522 reader with its antenna enabled must be in the circuit to read the card.',
      'Bringing multiple cards near the reader simultaneously can cause a collision.',
    ],
  },

  neo6m: {
    purpose:
      'A GPS receiver module that outputs latitude, longitude, altitude, speed, and UTC time from satellite signals as NMEA sentences (GPGGA, GPRMC) over 9600 baud UART.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TX', connect: 'D4 (Arduino SoftwareSerial RX)' },
      { pin: 'RX', connect: 'D3 (Arduino SoftwareSerial TX, optional)' },
    ],
    code: `#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>

SoftwareSerial gpsSerial(4, 3); // RX=4, TX=3
TinyGPSPlus gps;

void setup() {
  Serial.begin(9600);
  gpsSerial.begin(9600);
}

void loop() {
  while (gpsSerial.available()) gps.encode(gpsSerial.read());
  if (gps.location.isUpdated()) {
    Serial.print(gps.location.lat(), 5); Serial.print(", ");
    Serial.println(gps.location.lng(), 5);
  }
}`,
    caution: [
      'Cross-connect UART lines: module TX goes to Arduino RX, and module RX goes to Arduino TX.',
      'The module data pins use 3.3 V logic; use a 1 kΩ + 2 kΩ voltage divider if sending data from a 5 V Arduino to RX.',
      'The default baud rate is 9600 baud.',
    ],
  },

  'sd-card': {
    purpose:
      'A microSD card module that reads and writes FAT16/FAT32 files over SPI. Used for persistent sensor data logging (datalogger).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CS', connect: 'D10 (or D4)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
    ],
    code: `#include <SPI.h>
#include <SD.h>

void setup() {
  Serial.begin(9600);
  if (!SD.begin(10)) { Serial.println("SD init failed"); return; }
  File f = SD.open("LOG.TXT", FILE_WRITE);
  if (f) { f.println("Hello SD"); f.close(); }
}

void loop() {}`,
    caution: [
      'Filenames must follow the classic FAT 8.3 format (up to 8 characters name + 3 characters extension).',
      'Data is not committed to the file until f.close() or f.flush() is called after writing.',
      'On Uno, the SD library reserves ~512 bytes of RAM buffer; monitor SRAM usage when combining with other heavy libraries.',
    ],
  },

  // --- Outputs ---
  servo: {
    purpose:
      'An SG90 hobby servo motor offering precise angle control between 0° and 180°. Positions itself according to a 544–2400 µs pulse width on a 50 Hz (20 ms period) control signal.',
    wiring: [
      { pin: 'V+', connect: '5V (external 5 V supply for multiple servos)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'PWM', connect: 'D9' },
    ],
    code: `#include <Servo.h>

Servo s;

void setup() {
  s.attach(9);
}

void loop() {
  s.write(0);   delay(1000);
  s.write(90);  delay(1000);
  s.write(180); delay(1000);
}`,
    caution: [
      'analogWrite() generates 490/980 Hz PWM and will not drive a servo properly; always use the Servo.h library.',
      'Current draw can exceed 500 mA under load; power multiple servos from an external 5–6 V battery and tie grounds together.',
      'On Uno, the Servo library uses Timer1, which disables analogWrite() on D9 and D10.',
    ],
  },

  buzzer: {
    purpose:
      'A passive piezo buzzer that produces sound based on the frequency of an applied square wave. Driven with tone() for alarms, key beeps, and simple melodies.',
    wiring: [
      { pin: '1', connect: 'D8 (preferably via a 100 Ω series resistor)' },
      { pin: '2', connect: 'GND' },
    ],
    code: `const int BUZ = 8;

void setup() {}

void loop() {
  tone(BUZ, 440, 300); // A4 note (440 Hz)
  delay(500);
  tone(BUZ, 523, 300); // C5 note (523 Hz)
  delay(500);
}`,
    caution: [
      'Applying a steady digitalWrite(HIGH) to a passive buzzer will not produce continuous sound; generate a square wave with tone(pin, frequency).',
      'On Uno, tone() uses Timer2 and conflicts with analogWrite() on D3 and D11.',
    ],
  },

  mcp4725: {
    purpose:
      'A 12-bit I2C DAC module that converts digital values (0–4095) into true analog voltages (0–VCC). Used for waveform generation and precision analog control.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'VOUT', connect: 'Analog output (to measurement or target circuit)' },
      { pin: 'A0', connect: 'GND/unconnected: base address (0x62), VCC: +1 (0x63)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_MCP4725.h>

Adafruit_MCP4725 dac;

void setup() {
  dac.begin(0x62);
}

void loop() {
  dac.setVoltage(2048, false); // ~2.5 V (VCC=5V)
  delay(1000);
  dac.setVoltage(4095, false); // ~5.0 V
  delay(1000);
}`,
    caution: [
      'Output voltage follows VOUT = VCC × (code / 4096) and cannot exceed the supply voltage.',
      'VOUT is a low-current signal output (max ~25 mA); it cannot drive motors or heavy loads directly.',
      'Repeatedly writing to EEPROM (second parameter true) wears out a real chip; pass false for normal updates.',
    ],
  },

  ax12a: {
    purpose:
      'A smart serial robotics servo using Dynamixel Protocol 1.0. Provides 0–300° (0–1023) position, speed, and torque control with readable temperature and load feedback.',
    wiring: [
      { pin: 'VCC', connect: 'External 9–12 V battery (+)' },
      { pin: 'GND', connect: 'Battery (−) and Arduino GND (common)' },
      { pin: 'TX', connect: 'Arduino TX (e.g., Mega TX1 D18)' },
      { pin: 'RX', connect: 'Arduino RX (e.g., Mega RX1 D19)' },
    ],
    code: `// Protocol 1.0 WRITE packet to move servo ID=1 to position 512 (150 deg)
void moveAx12(byte id, int pos) {
  byte lo = pos & 0xFF, hi = (pos >> 8) & 0xFF;
  byte len = 5, inst = 3, addr = 30; // Goal Position
  byte chk = ~(id + len + inst + addr + lo + hi);
  byte pkt[] = {0xFF, 0xFF, id, len, inst, addr, lo, hi, chk};
  Serial.write(pkt, sizeof(pkt));
}

void setup() {
  Serial.begin(1000000); // default 1 Mbps
  moveAx12(1, 512);
}

void loop() {}`,
    caution: [
      'Requires at least 7 V (nominal 9–12 V) external power; it will not run from the Arduino 5V pin.',
      'The default baud rate is 1,000,000 bps (1 Mbps); SoftwareSerial cannot handle this speed, so use a hardware UART.',
      'When daisy-chaining multiple servos on the same bus, assign each a unique Servo ID (0–253).',
    ],
  },

  'motor-shield': {
    purpose:
      'An Adafruit v1-style motor shield with two L293D H-bridges and a 74HC595 shift register, capable of driving up to 4 DC motors (M1–M4) or 2 stepper motors.',
    wiring: [
      { pin: 'VIN / GND', connect: 'External 5–12 V motor battery (+ / −) and common GND' },
      { pin: 'DIR_LATCH / DIR_CLK / DIR_SER / DIR_EN', connect: 'D12 / D4 / D8 / D7' },
      { pin: 'PWM1 / PWM2 / PWM3 / PWM4', connect: 'D11 / D3 / D5 / D6' },
      { pin: 'M1A–M4B', connect: 'M+ and M- terminals of DC motors' },
    ],
    code: `#include <AFMotor.h>

AF_DCMotor motor1(1);

void setup() {
  motor1.setSpeed(180); // 0..255
}

void loop() {
  motor1.run(FORWARD);  delay(1500);
  motor1.run(RELEASE);  delay(500);
  motor1.run(BACKWARD); delay(1500);
}`,
    caution: [
      'Motor power (VIN) must be at least a 5 V external supply, and GND must be tied to Arduino GND.',
      'The L293D delivers ~600 mA continuous current per channel with a ~1.5–2 V voltage drop.',
      'Pins D3–D8, D11, and D12 are used by the shield; avoid conflicting sensors on these pins.',
    ],
  },

  'relay-module': {
    purpose:
      'An electromagnetic relay module that switches high-current or separately powered loads from a low-power microcontroller pin. Provides COM–NO and COM–NC contacts.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'IN', connect: 'D7' },
      { pin: 'COM / NO / NC', connect: 'Switched load circuit (common / normally open / normally closed)' },
    ],
    code: `const int RELAY = 7;

void setup() {
  pinMode(RELAY, OUTPUT);
}

void loop() {
  digitalWrite(RELAY, HIGH); // energizes in active-HIGH mode
  delay(1000);
  digitalWrite(RELAY, LOW);
  delay(1000);
}`,
    caution: [
      'Check the "Trigger" setting in part properties: in optocoupled active-LOW mode, the relay energizes on LOW and releases on HIGH.',
      'A 5 V relay coil draws ~70 mA; power multi-channel relay boards from a separate 5 V supply.',
      'The contact side (COM/NO/NC) is isolated from the coil; follow electrical safety precautions when working with high voltages.',
    ],
  },

  '7segment': {
    purpose:
      'A 1-, 2-, or 4-digit display made of A–G and DP segment LEDs for showing numeric values. Multi-digit models are driven via time-division multiplexing.',
    wiring: [
      { pin: 'A–G, DP', connect: 'Digital pins (e.g., D2–D9), each through a separate 220 Ω resistor' },
      { pin: 'COM.1 / COM.2 (1 digit)', connect: 'GND for common cathode, 5V for common anode' },
      { pin: 'DIG1–DIG4 (2/4 digits)', connect: 'Digit select pins (cathode: active-LOW, anode: active-HIGH)' },
    ],
    code: `// Display digit "3" on a 1-digit common-cathode 7-segment (A..G -> D2..D8)
const byte DIG3[7] = {1, 1, 1, 1, 0, 0, 1};

void setup() {
  for (int i = 0; i < 7; i++) {
    pinMode(2 + i, OUTPUT);
    digitalWrite(2 + i, DIG3[i]);
  }
}

void loop() {}`,
    caution: [
      'Place a separate 220 Ω resistor on each A–G and DP segment rather than one on the common pin; otherwise brightness varies with the number of lit segments.',
      'If common anode is selected, segments light on LOW and the common pin connects to 5V.',
      'On multi-digit displays, lighting all 8 segments at once can exceed the 40 mA DIG pin limit; use driver transistors (NPN/PNP) in real circuits.',
    ],
  },

  'stepper-28byj': {
    purpose:
      'A 5 V unipolar stepper motor with a 1:64 gearbox and ULN2003 driver board. Offers slow, precise positioning at roughly 2048 full steps (4096 half steps) per revolution.',
    wiring: [
      { pin: '+', connect: '5V (external 5 V supply preferred)' },
      { pin: '-', connect: 'GND (common ground)' },
      { pin: 'IN1 / IN2 / IN3 / IN4', connect: 'D8 / D9 / D10 / D11' },
    ],
    code: `#include <Stepper.h>

// For 28BYJ-48, pin order must be IN1-IN3-IN2-IN4
Stepper stp(2048, 8, 10, 9, 11);

void setup() {
  stp.setSpeed(10); // RPM (max ~15 RPM)
}

void loop() {
  stp.step(512);  // 90 degrees
  delay(1000);
  stp.step(-512);
  delay(1000);
}`,
    caution: [
      'Pass pins to the Stepper library in (8, 10, 9, 11) order, i.e., IN1–IN3–IN2–IN4; wrong phase ordering makes the motor vibrate without rotating.',
      'Above ~15 RPM the rotor will skip steps.',
      '5 V coil current can reach ~250 mA; do not power multiple motors from a USB port.',
    ],
  },

  a4988: {
    purpose:
      'A current-controlled bipolar stepper driver board (e.g., for NEMA17) controlled with just STEP and DIR pins, supporting microstepping down to 1/16 step.',
    wiring: [
      { pin: 'VMOT / GND.1', connect: 'External 8–35 V battery (+ / −) with a 100 µF capacitor' },
      { pin: 'VDD / GND.2', connect: '5V / GND (common ground)' },
      { pin: 'STEP / DIR', connect: 'D3 / D2' },
      { pin: 'RESET', connect: 'Bridge to SLEEP pin (both must be HIGH)' },
      { pin: 'EN', connect: 'Unconnected/GND (enabled); pulling HIGH disables the motor' },
    ],
    code: `const int DIR = 2, STEP = 3;

void setup() {
  pinMode(DIR, OUTPUT);
  pinMode(STEP, OUTPUT);
  digitalWrite(DIR, HIGH);
}

void loop() {
  digitalWrite(STEP, HIGH);
  delayMicroseconds(5); // at least 1 us
  digitalWrite(STEP, LOW);
  delayMicroseconds(1500);
}`,
    caution: [
      'Always tie RESET to SLEEP (or HIGH); otherwise the driver stays in reset and the motor will not turn.',
      'VMOT requires at least an 8 V external supply; on real hardware place a 100 µF capacitor across VMOT–GND.1 and never disconnect motor wires while powered.',
      'The STEP pulse must stay HIGH for at least 1 µs; MS1/MS2/MS3 select 1/2, 1/4, 1/8, or 1/16 microstepping.',
    ],
  },

  l298n: {
    purpose:
      'A dual H-bridge motor driver module capable of driving two DC motors (or one bipolar stepper motor) forward, reverse, and with PWM speed control.',
    wiring: [
      { pin: '12V / GND', connect: 'External 7–12 V battery (+ / −) and Arduino GND' },
      { pin: '5V', connect: 'Arduino 5V if 12V < 7 V (onboard regulator active at 7 V+)' },
      { pin: 'ENA / IN1 / IN2', connect: 'D5 (PWM) / D8 / D9 (Channel A)' },
      { pin: 'OUT1 / OUT2', connect: 'DC motor M+ / M-' },
    ],
    code: `const int ENA = 5, IN1 = 8, IN2 = 9;

void setup() {
  pinMode(ENA, OUTPUT); pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
}

void loop() {
  digitalWrite(IN1, HIGH); digitalWrite(IN2, LOW);
  analogWrite(ENA, 180); // forward speed
  delay(1500);
  analogWrite(ENA, 0);   // stop
  delay(500);
}`,
    caution: [
      'To use ENA/ENB for PWM speed control, uncheck "ENA/ENB jumper installed" in part properties; PWM has no effect while the jumper is installed.',
      'The L298N drops roughly 2 V across its outputs; a 7–9 V supply is appropriate for 6 V motors.',
      'The 12V supply ground and Arduino GND must always be connected together.',
    ],
  },

  'dc-motor': {
    purpose:
      'A 6 V hobby DC motor whose rotation direction depends on polarity and whose speed scales with the applied DC voltage. Used for robot wheels and fan mechanisms.',
    wiring: [
      { pin: 'M+', connect: 'Motor driver output (L298N OUT1 or shield M1A)' },
      { pin: 'M-', connect: 'Motor driver output (L298N OUT2 or shield M1B)' },
    ],
    code: `// A DC motor must not connect directly to an Arduino pin; drive it with an L298N / MOSFET.
const int IN1 = 8, IN2 = 9, ENA = 5;

void setup() {
  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); pinMode(ENA, OUTPUT);
}

void loop() {
  digitalWrite(IN1, HIGH); digitalWrite(IN2, LOW);
  analogWrite(ENA, 150);
}`,
    caution: [
      'Never connect directly to an Arduino digital pin; startup (stall) current will burn the pin and back-EMF can damage the board.',
      'Nominal voltage is 6 V; continuous operation above 9 V overheats the motor—use PWM to reduce average voltage if needed.',
      'Reverse polarity on M+ and M- through an H-bridge (L298N / L293D) to change direction.',
    ],
  },

  // --- Displays ---
  ssd1306: {
    purpose:
      'A 128×64 pixel monochrome I2C OLED graphic display. Widely used for text, icons, and graphics thanks to its high contrast.',
    wiring: [
      { pin: 'VIN (or 3V3)', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'A4 (I2C SDA)' },
      { pin: 'CLK', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void setup() {
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  oled.clearDisplay();
  oled.setTextSize(2);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 10);
  oled.println("Hello!");
  oled.display();
}

void loop() {}`,
    caution: [
      'On this module the I2C pins are labeled DATA (SDA) and CLK (SCL); DC, RST, and CS are left unconnected in I2C mode.',
      'The default I2C address is 0x3C (0x3D can be selected in properties); drawings do not appear until oled.display() is called.',
      'Adafruit_SSD1306 allocates a 1024-byte display buffer (half of Uno SRAM); watch for memory overflow when using large arrays.',
    ],
  },

  max7219: {
    purpose:
      'A driver module that controls an 8×8 red LED matrix using 3 SPI-like pins (DIN, CLK, CS). Up to 4 modules can be daisy-chained via DOUT for scrolling text.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DIN', connect: 'D11 (MOSI)' },
      { pin: 'CLK', connect: 'D13 (SCK)' },
      { pin: 'CS', connect: 'D10' },
      { pin: 'DOUT', connect: 'DIN pin of the next module (optional)' },
    ],
    code: `#include <LedControl.h>

LedControl lc(11, 13, 10, 1); // DIN=11, CLK=13, CS=10, 1 module

void setup() {
  lc.shutdown(0, false);
  lc.setIntensity(0, 6);
  lc.clearDisplay(0);
  lc.setRow(0, 2, B00100100); // two eyes
  lc.setRow(0, 5, B01000010);
  lc.setRow(0, 6, B00111100); // smile
}

void loop() {}`,
    caution: [
      'Starts in shutdown mode on power-up; always call lc.shutdown(0, false) to enable the display.',
      'When daisy-chaining multiple modules, lighting all LEDs increases current draw; keep intensity (0–15) moderate or use an external 5 V supply.',
    ],
  },

  tm1637: {
    purpose:
      'A 4-digit 7-segment clock/counter display driven with just two control pins (CLK, DIO). Its built-in driver IC saves Arduino pins and includes a center colon (:).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CLK', connect: 'D2' },
      { pin: 'DIO', connect: 'D3' },
    ],
    code: `#include <TM1637Display.h>

TM1637Display disp(2, 3); // CLK=2, DIO=3

void setup() {
  disp.setBrightness(5); // 0..7
}

void loop() {
  disp.showNumberDecEx(1234, 0b01000000, true); // 12:34
  delay(1000);
}`,
    caution: [
      'The TM1637 protocol resembles I2C but is not standard I2C; do not share it with the I2C bus (A4/A5)—use two dedicated digital pins.',
      'Digits may not appear until setBrightness() is called or the display is turned on.',
    ],
  },

  ili9341: {
    purpose:
      'A 2.8-inch, 240×320 pixel, 16-bit color (RGB565) SPI TFT LCD display. Used for rich graphical interfaces, gauges, and color drawings.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CS', connect: 'D10' },
      { pin: 'RST', connect: 'D8 (or 3.3V)' },
      { pin: 'D/C', connect: 'D9' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MISO', connect: 'D12 (optional)' },
      { pin: 'LED', connect: '3.3V or 5V (backlight)' },
    ],
    code: `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>

Adafruit_ILI9341 tft(10, 9, 8); // CS=10, DC=9, RST=8

void setup() {
  tft.begin();
  tft.fillScreen(ILI9341_BLACK);
  tft.setTextColor(ILI9341_YELLOW);
  tft.setTextSize(3);
  tft.setCursor(20, 40);
  tft.println("TFT Ready");
}

void loop() {}`,
    caution: [
      'If the LED pin is not connected to power (3.3V/5V), the backlight stays off and graphics appear very dark.',
      'Real ILI9341 logic pins operate at 3.3 V; use a level shifter with a 5 V Uno.',
      'Clearing the entire screen with fillScreen() every loop is slow; update only the regions that change.',
    ],
  },

  lcd1602: {
    purpose:
      'A classic HD44780 parallel character LCD displaying 2 rows × 16 characters. Driven with 6 digital pins in 4-bit mode (RS, E, D4–D7).',
    wiring: [
      { pin: 'VSS / K', connect: 'GND' },
      { pin: 'VDD', connect: '5V' },
      { pin: 'V0', connect: '10 kΩ potentiometer SIG (or GND for contrast)' },
      { pin: 'RW', connect: 'GND (write-only mode)' },
      { pin: 'A', connect: '220 Ω resistor → 5V (backlight)' },
      { pin: 'RS / E', connect: 'D12 / D11' },
      { pin: 'D4 / D5 / D6 / D7', connect: 'D5 / D4 / D3 / D2' },
    ],
    code: `#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Hello World!");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print(millis() / 1000);
  delay(200);
}`,
    caution: [
      'If the V0 contrast pin is left floating, characters will not be visible; connect a 10 kΩ potentiometer or GND (0–1.5 V).',
      'Always place a ~220 Ω series resistor on pin A (backlight anode); connecting directly to 5V overdrives the backlight LED.',
      'Connect RW to GND, and use setCursor() to overwrite text instead of calling lcd.clear() on every loop.',
    ],
  },

  'lcd1602-i2c': {
    purpose:
      'A 16×2 character LCD with an onboard PCF8574 I2C backpack. Uses only 2 data pins (SDA, SCL), greatly reducing wiring clutter.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello I2C!");
}

void loop() {}`,
    caution: [
      'The I2C address is 0x27 for PCF8574T and 0x3F for PCF8574AT; make sure the address in code matches the part properties.',
      'Requires a 5 V supply; contrast is very weak at 3.3 V.',
      'Do not forget to call lcd.backlight() to turn on the display backlight.',
    ],
  },

  'lcd2004-i2c': {
    purpose:
      'A wide 4-row × 20-character (80-character) LCD module with a PCF8574 I2C interface. Ideal for displaying multiple sensor readings and menu lines at once.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 20, 4);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0); lcd.print("Line 1: Temp");
  lcd.setCursor(0, 2); lcd.print("Line 3: Pressure");
}

void loop() {}`,
    caution: [
      'Pass the exact dimensions (0x27, 20, 4) to the constructor; wrong dimensions cause rows 3 and 4 to shift.',
      'Requires 5 V power, and the I2C address can be 0x27 or 0x3F.',
      'To avoid flicker, overwrite with trailing spaces using setCursor() instead of calling lcd.clear() inside the loop.',
    ],
  },

  // --- Wireless ---
  nrf24l01: {
    purpose:
      'A low-cost 2.4 GHz SPI radio transceiver module for bidirectional packet-based communication (up to 32 bytes per payload). Used for wireless control between two Arduinos.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (strictly not 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CE', connect: 'D9' },
      { pin: 'CSN', connect: 'D10' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
    ],
    code: `#include <SPI.h>
#include <RF24.h>

RF24 radio(9, 10); // CE=9, CSN=10
const byte addr[6] = "00001";

void setup() {
  radio.begin();
  radio.openWritingPipe(addr);
  radio.stopListening();
}

void loop() {
  const char msg[] = "Hello";
  radio.write(&msg, sizeof(msg));
  delay(1000);
}`,
    caution: [
      'VCC must strictly be 3.3 V (maximum 3.6 V); 5 V will destroy the module. The signal pins, however, are 5 V tolerant.',
      'In real circuits, solder a 10 µF capacitor directly across the module VCC and GND pins for stable transmission.',
      'Use the same channel, data rate, and 5-byte pipe address on both transmitter and receiver.',
    ],
  },

  hc05: {
    purpose:
      'A classic Bluetooth (SPP) serial bridge module capable of operating as either Master or Slave. Establishes wireless UART links with a phone (bt-phone) or a second HC-05/HC-06.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: 'D11 (SoftwareSerial TX) via 1 kΩ + 2 kΩ divider' },
      { pin: 'EN', connect: 'Unconnected (data mode) or 3.3V (AT command mode)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
}

void loop() {
  if (bt.available()) Serial.write(bt.read());
  if (Serial.available()) bt.write(Serial.read());
}`,
    caution: [
      'The RXD pin uses 3.3 V logic; connect a 1 kΩ + 2 kΩ voltage divider from a 5 V Arduino TX to RXD (TX→1k→RXD→2k→GND).',
      'Holding EN HIGH at power-on enters AT command mode at 38400 baud; default data mode baud rate is 9600 baud.',
      'Cross-connect UART lines: module TXD → board RX, module RXD ← board TX.',
    ],
  },

  hc06: {
    purpose:
      'A Slave-only classic Bluetooth (SPP) serial module. Transfers data like a transparent serial port once paired with a virtual phone (bt-phone) or a Master HC-05.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: 'D11 (SoftwareSerial TX) via 1 kΩ + 2 kΩ divider' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
}

void loop() {
  if (bt.available()) {
    char c = bt.read();
    Serial.write(c);
    bt.println("Received");
  }
}`,
    caution: [
      'The RXD input uses 3.3 V logic; step down a 5 V Arduino TX line with a 1 kΩ + 2 kΩ voltage divider.',
      'HC-06 only accepts AT commands (without line endings, e.g., AT+NAME...) when not connected.',
      'Master role is not supported; two HC-06 modules cannot connect directly to each other.',
    ],
  },

  'bt-phone': {
    purpose:
      'A virtual Bluetooth terminal phone that pairs with HC-05, HC-06, or an ESP32 running classic Bluetooth (BluetoothSerial) to send and receive text. Has no wires.',
    wiring: [],
    code: `// The virtual phone has no pins; it talks to HC-05/HC-06 or ESP32 BluetoothSerial.
// Example: echo incoming messages from HC-06 (SoftwareSerial)
#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void setup() { bt.begin(9600); }
void loop() { if (bt.available()) bt.write(bt.read()); }`,
    caution: [
      'Uses classic Bluetooth (SPP); for BLE, choose the "Virtual Phone (BLE)" (ble-phone) part instead.',
      'Increasing the extra distance setting above ~10 m may drop the connection out of range.',
    ],
  },

  'ble-phone': {
    purpose:
      'A virtual phone that connects to Bluetooth Low Energy (BLE) GATT servers on ESP32 and ESP32-C3 boards to read, write, and monitor notifications (notify) on characteristics. Has no wires.',
    wiring: [],
    code: `// Minimal BLE server example for ESP32 / ESP32-C3 (Arduino BLE)
#include <BLEDevice.h>
#include <BLEServer.h>

void setup() {
  BLEDevice::init("SimBLE");
  BLEServer *srv = BLEDevice::createServer();
  BLEService *svc = srv->createService("180F");
  BLECharacteristic *ch = svc->createCharacteristic(
    "2A19", BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE
  );
  ch->setValue("95");
  svc->start();
  BLEDevice::getAdvertising()->start();
}

void loop() {}`,
    caution: [
      'Works only with BLE-capable boards (ESP32, ESP32-C3); it will not connect to an Arduino Uno or HC-05/HC-06.',
      'If "Target device name" in the properties panel is left blank, it connects to the nearest advertising BLE device.',
    ],
  },

  sx1276: {
    purpose:
      'A long-range, low-power LoRa (Ra-02) SPI radio transceiver module. Used to transmit sensor data over distances of several kilometers.',
    wiring: [
      { pin: '3.3V', connect: '3.3V (strictly not 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'NSS', connect: 'D10 (via level shifter)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
      { pin: 'RST', connect: 'D9' },
      { pin: 'DIO0', connect: 'D2 (packet interrupt)' },
    ],
    code: `#include <SPI.h>
#include <LoRa.h>

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2); // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) { Serial.println("LoRa not found"); while (1); }
}

void loop() {
  LoRa.beginPacket();
  LoRa.print("Hello LoRa");
  LoRa.endPacket();
  delay(2000);
}`,
    caution: [
      'Both power (3.3V, max 3.7 V) and SPI logic pins (NSS, SCK, MOSI, RST) are 3.3 V; use a level shifter with a 5 V Arduino.',
      'On a real module, transmitting without an antenna attached can damage the RF output stage.',
      'Transmitter and receiver must use the same frequency (433E6 / 868E6), spreading factor (SF), and bandwidth (BW).',
    ],
  },

  'rf433-tx': {
    purpose:
      'An FS1000A transmitter module that sends wireless data in the 433.92 MHz band using simple ASK/OOK modulation. Used for remote controls and one-way sensor links.',
    wiring: [
      { pin: 'VCC', connect: '5V (supports 3–12 V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'D12' },
    ],
    code: `#include <RH_ASK.h>
#include <SPI.h>

RH_ASK rf(2000, 11, 12); // bps, rx=11, tx=12

void setup() {
  rf.init();
}

void loop() {
  const char *msg = "Hello";
  rf.send((uint8_t *)msg, strlen(msg));
  rf.waitPacketSent();
  delay(1000);
}`,
    caution: [
      'The carrier transmits continuously while DATA is HIGH; use an encoding library such as RadioHead (RH_ASK) or RCSwitch rather than raw data.',
      'In real circuits, solder a ~17.3 cm quarter-wave wire antenna to the ANT pad for good range.',
    ],
  },

  'rf433-rx': {
    purpose:
      'An XY-MK-5V receiver module for 433.92 MHz ASK/OOK transmissions. Outputs digital pulses on the DATA pin from signals sent by an FS1000A transmitter (rf433-tx).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'D11' },
    ],
    code: `#include <RH_ASK.h>
#include <SPI.h>

RH_ASK rf(2000, 11, 12); // rx=11

void setup() {
  Serial.begin(9600);
  rf.init();
}

void loop() {
  uint8_t buf[32];
  uint8_t len = sizeof(buf);
  if (rf.recv(buf, &len)) {
    buf[len] = 0;
    Serial.println((char *)buf);
  }
}`,
    caution: [
      'When no signal is present, automatic gain control produces continuous random noise on DATA; this is normal and filtered out by protocol libraries (RH_ASK / RCSwitch).',
      'Requires 5 V power; match the bitrate (bps) and protocol with the transmitter.',
    ],
  },

  e32: {
    purpose:
      'An EBYTE E32-433T20D UART-based long-range LoRa radio module. Sends transparent or addressed wireless data over a serial port without requiring an SPI library.',
    wiring: [
      { pin: 'VCC', connect: '5V (or 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: 'D11 (SoftwareSerial TX, 3.3 V logic)' },
      { pin: 'M0 / M1', connect: 'GND / GND (Normal transparent mode)' },
      { pin: 'AUX', connect: 'D4 (busy/ready status, optional)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial e32(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  e32.begin(9600); // default 9600 baud
}

void loop() {
  e32.println("E32 Test");
  delay(2000);
}`,
    caution: [
      'Operating mode is selected via M0/M1: 00 = Normal, 11 = Config/Sleep (configuration commands are accepted at 9600 baud).',
      'Two modules must share the same channel and compatible address settings to communicate.',
      'RXD, M0, and M1 use 3.3 V logic levels; use voltage dividers with a 5 V Arduino.',
    ],
  },

  'sbus-receiver': {
    purpose:
      'A Futaba/FrSky-style SBUS receiver that outputs 16 proportional RC channels (range 172–1811) over a single serial line at 100,000 baud (8E2, inverted).',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SBUS', connect: 'Hardware UART RX (via inverter; Mega RX1 D19 or ESP32)' },
    ],
    code: `// Reading SBUS (100000 baud, 8E2) on a Mega/ESP32 hardware serial port
byte frame[25];

void setup() {
  Serial.begin(115200);
  Serial1.begin(100000, SERIAL_8E2); // receiver output passes through inverter (default)
}

void loop() {
  if (Serial1.available() >= 25 && Serial1.read() == 0x0F) {
    Serial1.readBytes(frame + 1, 24);
    int ch1 = (frame[1] | (frame[2] << 8)) & 0x07FF;
    Serial.println(ch1); // center ~992
  }
}`,
    caution: [
      'A real SBUS signal is logically inverted (inverted UART); AVR boards require an external NPN transistor inverter. The simulator outputs the post-inverter signal by default; check "Inverted raw signal" to test the raw signal (on ESP32, decode with Serial1.begin(100000, SERIAL_8E2, RX, TX, true)).',
      'SoftwareSerial does not support 100,000 baud 8E2; use a hardware UART (Mega Serial1–3, ESP32, Pico).',
      'Channel center is 992 and endpoints are 172–1811; check the failsafe and frame-lost flags.',
    ],
  },

  esp01: {
    purpose:
      'An ESP8266-based wireless module that adds Wi-Fi and TCP/HTTP networking to an Arduino using AT commands. Controlled over a serial port (UART).',
    wiring: [
      { pin: 'VCC', connect: 'External 3.3V regulator (strictly not 5V)' },
      { pin: 'GND', connect: 'GND (common ground)' },
      { pin: 'CH_PD', connect: '3.3V (via 10 kΩ pull-up; chip enable)' },
      { pin: 'TX', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RX', connect: 'D11 (SoftwareSerial TX) via 1 kΩ + 2 kΩ divider' },
      { pin: 'RST / GPIO0 / GPIO2', connect: 'Unconnected (or 10 kΩ pull-up to 3.3V)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial esp(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  esp.begin(9600); // module configured to 9600 via AT+UART_DEF=9600,8,1,0,0
  esp.println("AT");
}

void loop() {
  if (esp.available()) Serial.write(esp.read());
  if (Serial.available()) esp.write(Serial.read());
}`,
    caution: [
      'Power must strictly be 3.3 V (max 3.6 V) and Wi-Fi transmission draws ~200 mA; the Uno 3.3V pin is insufficient—use an external 3.3 V regulator (AMS1117).',
      'If CH_PD is not connected to 3.3V, the module will not power on; GPIO0 and GPIO2 must be HIGH or left unconnected for normal operation.',
      'RX uses 3.3 V logic (use a 1 kΩ + 2 kΩ divider). Default baud rate is 115200 baud; switch to 9600 baud for stability on Uno SoftwareSerial or use Mega Serial1.',
    ],
  },
};
