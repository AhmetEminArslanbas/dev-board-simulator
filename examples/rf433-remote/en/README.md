# 433 MHz remote control (FS1000A transmitter + XY-MK-5V receiver, RCSwitch)
category: Wireless
difficulty: Hard
The transmitter Uno sends a 24-bit code every second with RCSwitch (5393 = LED on, 5396 = LED off); the receiver Uno decodes the code, prints it to serial, and drives the LED. The `RCSwitch` library (rc-switch) is installed automatically on first compile.

Realistic behaviors:
- The carrier turns on when the transmitter DATA pin is HIGH; the receiver reproduces edges on its DATA output with ~100 µs delay.
- When no carrier is present, the receiver output produces random noise pulses ("noise" on the receiver label), visible between transmissions as well. RCSwitch does not decode this noise as a valid code.
- Range is about 100 m in open air at 5 V supply. While running, select the transmitter and increase the "Extra distance" slider: out of range, the receiver decodes no codes and sees only noise. Lowering transmitter voltage (3 V) also reduces range.
- FS1000A operates at 3–12 V; the receiver requires at least 3 V.

Headless run: `npm run sim -- run examples/rf433-remote --until 3s --expect "received: 5393"`
