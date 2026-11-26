# Weather station — BME280 + DS3231 + SSD1306
category: Sensors
difficulty: Hard

Three I2C modules on one bus (A4/A5): DS3231 clock (0x68), BME280 temperature/humidity/pressure (0x76), OLED (0x3C). The clock starts with the computer's time; click the BME280 to change values while running.
