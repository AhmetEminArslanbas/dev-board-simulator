# RFID door — MFRC522 + card + servo + LED
category: Motors
difficulty: Hard

If the card in the reader's field has UID `DE AD BE EF`, the door opens (servo to 90°, green LED turns on) and locks again after 3 seconds; any other UID prints "ACCESS DENIED". While running, click the card or toggle "Near reader" in properties: moving the card away and back lets it be read again (the card enters HALT state after being read). To test another UID, stop the simulation and change the card's UID. MFRC522: SDA 10, SCK 13, MOSI 11, MISO 12, RST 9, 3.3V; servo pin 6, LED pin 7.
