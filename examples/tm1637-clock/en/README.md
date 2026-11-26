# TM1637 — minutes:seconds counter
category: Displays
difficulty: Easy

The 4-digit TM1637 module is driven over a two-wire (CLK + DIO) protocol; data is sent LSB first, and after each byte the module
acknowledges by pulling DIO LOW on the 9th clock pulse. The `TM1637Display` library writes digits and the colon with `showNumberDecEx`.

- The library switches the pin to input to leave the line high, so the module has pull-up resistors on CLK/DIO
  (the simulator models these as well).
- Brightness ranges from 0 to 7 (`setBrightness`).
