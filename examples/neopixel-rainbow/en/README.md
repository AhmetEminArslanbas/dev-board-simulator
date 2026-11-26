# NeoPixel ring — rainbow (WS2812B, 16 LEDs)
category: Displays
difficulty: Medium

The 16-LED ring is driven over a single wire from Arduino pin 6. `Adafruit_NeoPixel` sends 24 bits (GRB) per LED;
the simulator decodes the bits from the pulse width on DIN (0 ≈ 0.35 µs, 1 ≈ 0.7 µs) and latches the colors after
50 µs LOW.

- Brightness is kept low with `setBrightness(40)`: at full white, each LED draws ~60 mA, so 16 LEDs exceed the 500 mA USB limit.
- On a real circuit, place a 330 Ω resistor on DIN and a 1000 µF capacitor across power.
- To daisy-chain rings, connect DOUT to the next ring's DIN pin.
