# ESP32 DevKit V1: LED blink + button (GPIO bridge)
category: ESP32
difficulty: Easy

Real ESP32 firmware runs inside QEMU; GPIOs are connected to the circuit over the bridge. The LED on D23 blinks every 500 ms. The button on D4 is read with `INPUT_PULLUP` (LOW when pressed); each press is counted via `attachInterrupt(..., FALLING)` and printed to the serial monitor as `presses=N`.
