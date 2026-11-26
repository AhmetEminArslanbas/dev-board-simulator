# Bluetooth: LED control from phone (HC-06)
category: Wireless
difficulty: Medium
A virtual phone connects to the HC-06 module wired to an Uno. When the phone sends "ON" / "OFF", the LED on pin 8 turns on or off; the Uno sends the reply ("LED ON") back to the phone.

The phone (`bt-phone`) automatically connects around 1 s after startup to an HC-06 in range (~10 m) with a matching PIN (1234); once connected, it sends the `autoSend` text ("ON") once. While the simulation is running, select the phone, type "OFF" in the properties panel box, and click Send; the last received lines appear on the phone screen. A newline (\n) is appended to each sent message.

The HC-06 RXD input uses 3.3 V logic: the Uno's TX is stepped down to 3.3 V with a 1 kΩ + 2 kΩ divider (r1, r2). If you remove the divider, an info notice appears stating that the RXD pin sees 5 V. Raising the phone's "Extra distance" slider above 10 m drops the connection.

HC-06 AT commands only work when disconnected and are sent without a newline: `AT` → `OK`, `AT+NAMEdrone` → `OKsetname`, `AT+PIN4321` → `OKsetPIN`, `AT+BAUD4` → `OK9600`.

Headless run: `npm run sim -- run examples/bluetooth-phone --until 3s --expect "LED ON"`
