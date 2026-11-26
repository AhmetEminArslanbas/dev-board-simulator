# ESP32 DevKit V1: NEO-6M GPS (Serial2, 9600 baud)
category: ESP32
difficulty: Medium

The GPS module's TX pin is wired to the ESP32's RX2 pin (GPIO16), and its RX pin to TX2 (GPIO17). `Serial2.begin(9600, SERIAL_8N1, 16, 17)`
routes UART2 to these pins; the module sends GPGGA, GPGSA, GPGSV, and GPRMC sentences once per second and the sketch forwards each line to the
serial monitor. Position, satellite count, and fix status can be changed in the module's properties.

- The baud rate must match the module (NEO-6M: 9600); at a different rate, lines arrive with garbled characters.
- The module is powered from 3V3: its TX output is 3.3 V, as ESP32 pins are not 5 V tolerant.
- For parsing, the TinyGPSPlus library can be used (`gps.encode(Serial2.read())`).
