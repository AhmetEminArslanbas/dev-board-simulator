# ESP32 DevKit V1: 8-LED NeoPixel strip — rainbow (RMT)
category: ESP32
difficulty: Medium

The strip's DIN pin is wired to GPIO4. On ESP32, `Adafruit_NeoPixel` generates bits using the RMT peripheral: each bit is an RMT symbol
(1: ~0.7 µs HIGH, 0: ~0.35 µs HIGH), and the symbol list is forwarded from QEMU to the simulator and played back on GPIO4 with real timing.
The strip requires 5 V and is powered from VIN; the ESP32's 3.3 V data signal is read as HIGH at the input.

- For a single LED, library-free `rgbLedWrite(pin, r, g, b)` (formerly `neopixelWrite`) also uses RMT.
- Brightness is kept low with `setBrightness(60)`; at full white, each LED draws ~60 mA.
- On a real circuit, place a 330 Ω resistor on the DIN line and a 1000 µF capacitor across power; use a 3.3 V → 5 V level shifter if possible.
