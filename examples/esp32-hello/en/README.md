# ESP32 DevKit V1: Serial + millis + serial echo (QEMU)
category: ESP32
difficulty: Easy

Real ESP32 firmware runs inside QEMU. Type a line in the serial monitor: the board replies with "echo:<line>". No GPIO/I2C/SPI bridge yet (Phase 8b); only Serial works.
