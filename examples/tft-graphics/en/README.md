# ILI9341 2.8" TFT — graphics demo
category: Displays
difficulty: Hard

`Adafruit_ILI9341` drives the 240x320 display over hardware SPI (11/13); the D/C pin (9) selects command/data, and CS (10) selects the
device. The simulator handles CASET/PASET/RAMWR commands and RGB565 pixels, and applies rotation via MADCTL.

- Clearing the entire screen means 150 KB of SPI traffic (~0.3 s on AVR); the loop redraws only the changed region.
- The module's LED pin is the backlight; if left unconnected, the screen appears dark.
