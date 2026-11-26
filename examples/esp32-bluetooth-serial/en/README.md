# ESP32 Bluetooth Classic: LED control from phone
category: ESP32
difficulty: Medium
The classic ESP32 advertises as "ESP32-Sim" via `BluetoothSerial`; around 1 s after startup, the virtual phone (`bt-phone`) connects because its PIN (1234) matches and sends the "on" command from `autoSend`. The ESP32 turns the LED on D23 on or off and prints the reply ("LED is on") to both the phone and the serial port. You can turn the LED off by typing "off" in the phone's panel and clicking Send.

PIN: if the sketch does not call `SerialBT.setPin(...)`, 1234 is assumed. Changing the phone's PIN prevents connection and shows a PIN mismatch in the warnings panel. Range is about 10 m: increasing the ESP32's "ESP-NOW / Bluetooth extra distance" slider or moving the phone away drops the connection and the sketch prints "Phone disconnected".

ESP32 can also connect as master to an HC-05/HC-06: call `SerialBT.begin("name", true)`, then `SerialBT.connect("linvor")` (default HC-06 name) or `connect(address)`. ESP32-C3 does not support Bluetooth Classic; `begin()` returns false there.

Headless run: `npm run sim -- run examples/esp32-bluetooth-serial --until 6s --expect "LED on"`
