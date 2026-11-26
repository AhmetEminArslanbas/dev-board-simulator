# ESP32: connect to WiFi and fetch a web page
category: ESP32
difficulty: Medium

The ESP32 connects to the simulator's virtual WiFi network (`HomeWiFi`, password `12345678`), prints its IP and MAC address, then fetches `http://example.com/` with `HTTPClient` and prints the page title to the serial monitor. The virtual network uses the computer's internet connection (the board's "Internet access" setting).

The green LED on D23 stays on while connected. While running, select the board and move the "WiFi signal strength" slider: the RSSI value changes. Dragging the slider to -100 dBm moves the access point out of range, dropping the connection and turning the LED off; bringing the signal back makes the board reconnect automatically.

Try changing the password in the sketch to a wrong one: a comparison against the configured password appears in the warnings panel.
