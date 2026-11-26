# ESP32-C3 DevKitM-1: Serial + millis + serial echo (QEMU)
category: ESP32
difficulty: Easy

Real ESP32-C3 firmware runs inside QEMU. Type a line in the serial monitor: the board replies with "echo:<line>". No GPIO/I2C/SPI bridge yet (Phase 8b); only Serial works.
