# GPS logger — NEO-6M + SD card
category: Sensors
difficulty: Hard

The NEO-6M sends NMEA sentences every second (SoftwareSerial pin 3, 9600 baud); the sketch appends `$GPGGA` and `$GPRMC` sentences to `GPS.TXT` on the SD card. Change the GPS latitude/longitude/speed/satellite values and the "fix" checkbox in the properties panel while running (with fix off, sentences arrive with empty fields). Selecting the SD card module shows the files in the root directory and their sizes in the properties panel. SD: CS 4, SCK 13, MOSI 11, MISO 12; card contents are cleared when the simulation stops.
