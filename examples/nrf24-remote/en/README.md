# nRF24L01 remote control (two Unos)
category: Wireless
difficulty: Hard
Pressing the button on the transmitter (tx) toggles the LED on the receiver (rx) and logs it to serial; the transmitter also sends a "heartbeat" packet every second.

To observe packet loss: while the simulation is running, select the transmitter's nRF24 module and increase the "Extra distance" slider (0–2000 m), or move the parts apart on the canvas (1 px = 1 cm; new positions take effect after restarting the simulation). At PA_LOW (−12 dBm) and 1 Mbps, the link starts dropping around 15–20 m: the transmitter prints "NO ACK (MAX_RT)" and the receiver sees no packets. Reducing the distance restores the link automatically. The label on each module shows sent/received/lost packet counts and the last RSSI value.

Headless run (button not pressed, heartbeat only): `npm run sim -- run examples/nrf24-remote --until 3s`
