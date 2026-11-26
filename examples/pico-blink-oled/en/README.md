# Raspberry Pi Pico: blinking LED, OLED, and button
category: Pico
difficulty: Easy

The Pico's onboard LED (GP25) blinks once per second. The SSD1306 OLED (I2C0, GP4/GP5) displays uptime and the button (GP14, internal pull-up) press count; the count is also printed over USB serial.

Pico logic level is 3.3 V: the OLED is powered from `3V3`; do not connect a 5 V output to a GPIO. The CPU speed property (`clockMHz`) is lowered to speed up simulation; setting it to 125 reaches real Pico speed, but the simulation runs slower than real time.
