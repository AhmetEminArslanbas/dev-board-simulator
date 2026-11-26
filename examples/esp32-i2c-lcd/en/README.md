# ESP32 DevKit V1: I2C LCD 16x2 (Wire bridge)
category: ESP32
difficulty: Medium

Real ESP32 firmware runs inside QEMU; `Wire` transactions are forwarded over the bridge to simulated I2C devices. The LCD backpack (PCF8574, address 0x27) is wired to SDA=GPIO21, SCL=GPIO22; the first line displays "Hello ESP32", and the second line displays elapsed seconds.

The LCD module requires 5 V and is powered from VIN. Because the 4.7 kΩ pull-ups on the backpack pull SDA/SCL up to 5 V, the simulator raises an overvoltage warning on the ESP32 pins: this is a real risk on actual hardware as well. On a real circuit, use a bidirectional level shifter (e.g. a BSS138 module) for SDA/SCL.
