# Multiple DS18B20 — two temperature sensors on one bus
category: Sensors
difficulty: Medium

Two DS18B20 sensors are connected to the same 1-Wire bus (pin 2); the line is pulled up to 5V with a 4.7 kΩ resistor. The library discovers both via ROM search and reads each one separately. You can change each sensor's temperature with the slider during simulation. Removing the pull-up resistor triggers a warning.
