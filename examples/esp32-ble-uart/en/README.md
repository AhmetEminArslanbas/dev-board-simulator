# ESP32 BLE UART: sensor notifications to phone, LED command from phone
category: ESP32
difficulty: Hard
The ESP32 advertises as "ESP32-Sim-BLE" using `BLEDevice` and exposes the Nordic UART Service (NUS). The virtual phone (`ble-phone`) connects to the nearest advertising device, automatically subscribes to the TX characteristic (notify), and displays the incoming potentiometer value ("pot=2048") every second. Typing `led on` or `led off` into the "Write" box in the phone's properties panel and clicking Send writes to the RX characteristic and turns the LED on D23 on or off.

When the connection drops (move the phone away with the extra distance slider), the sketch restarts advertising inside `onDisconnect`; without this, the ESP32 will not be found again and an explanation appears in the warnings panel. Because the default MTU is 23, each notification carries at most 20 bytes; call `BLEDevice::setMTU(517)` for longer payloads. You can read readable characteristics by entering a characteristic UUID (e.g. `2a37`) or `*` in the "Read" box.

ESP32 and ESP32-C3 share the same library; only the server (peripheral) role is supported, without `BLEScan`/`BLEClient`.

Headless run: `npm run sim -- run examples/esp32-ble-uart --until 6s --expect "BLE ready"`
