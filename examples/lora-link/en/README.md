# LoRa link (two Unos + SX1276 / RA-02)
category: Wireless
difficulty: Hard
The transmitter (tx) sends "packet N" every 0.7 s; the receiver (rx) prints the text and RSSI/SNR values to the serial port. Frequency is 433 MHz, spreading factor SF9, bandwidth 125 kHz (sandeepmistry `LoRa` library, installed automatically on first compile).

Experiments:
- Change `SPREADING_FACTOR` to 12 in the transmitter sketch: airtime increases from ~0.12 s to ~1 s (the transmitter prints "airtime ... ms"), and nothing is received unless the receiver uses the same value.
- While the simulation is running, select the transmitter module and increase the "Extra distance" slider: SF7 stops receiving around 60 km, SF9 around 110 km, while SF12 still receives even at the end of the slider (200 km, open terrain, path loss exponent 2.4). Once the receiver drops out, nothing is printed to serial and the "lost" counter on the module label increases.
- The SX1276 chip operates at 3.3 V. Connecting it to 5 V triggers a warning; on real hardware, a level shifter or 1 kΩ + 2 kΩ voltage divider is required on NSS, SCK, and MOSI (the simulation allows direct wiring with an info message).

Headless run: `npm run sim -- run examples/lora-link --until 3s --expect "received: packet"`
