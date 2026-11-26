# ESP-NOW: wireless data between two ESP32 boards
category: ESP32
difficulty: Hard
The sender (`sender`) transmits the potentiometer value (D34) to the receiver (`receiver`) every 100 ms over ESP-NOW; the receiver prints the value to serial and adjusts the LED (D23) brightness via PWM. The sender prints each packet's delivery result to serial as "Delivery: OK/FAIL".

The receiver's MAC address is hardcoded in the sketch (`24:0A:C4:AC:66:70`): simulator MACs are derived from the part ID, so the part ID must remain `receiver`. The receiver also prints its own MAC on startup.

To see out-of-range behavior: while the simulation is running, select an ESP32 and increase the "ESP-NOW extra distance" slider (0–2000 m); the sender prints "Delivery: FAIL", the LED freezes, and distance and signal strength appear in the warnings panel. Moving the boards apart on the canvas has the same effect.

Headless run: `npm run sim -- run examples/esp32-espnow --until 3s`
