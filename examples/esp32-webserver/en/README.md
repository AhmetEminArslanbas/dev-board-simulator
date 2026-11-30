# ESP32: web server (LED and potentiometer)
category: ESP32
difficulty: Hard

The ESP32 connects to virtual WiFi and starts a `WebServer` on port 80. The page shows the potentiometer value and provides links to turn the LED on D23 on and off.

Once the board connects, a **🌐 Web page** button appears in the toolbar (the same `http://127.0.0.1:<port>/` address is also listed under Warnings): the simulator forwards the board's port 80 to a free port on this computer. The 192.168.1.100 address in the serial monitor only exists on the virtual network and will not open in a browser. Click the button; clicking "Turn on" lights up the LED in the circuit. The serial monitor prints the client address seen by the board (requests arrive via the virtual network gateway 192.168.1.1).

In this example, the board's "Internet access" setting is off: the board cannot reach the outside network, but the forwarded web server still works.
