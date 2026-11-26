# RFID kapı — MFRC522 + kart + servo + LED
kategori: Motorlar
zorluk: Zor

Okuyucunun alanındaki kartın UID'si `DE AD BE EF` ise kapı açılır (servo 90°, yeşil LED yanar) ve 3 saniye sonra kilitlenir; başka UID'de "ACCESS DENIED" yazar. Çalışırken karta tıkla ya da özelliklerden "Okuyucuya yakın" kutusunu aç/kapat: kartı uzaklaştırıp tekrar yaklaştırınca yeniden okunur (kart okunduktan sonra HALT durumuna geçer). Başka bir UID denemek için durdurup kartın UID'sini değiştir. MFRC522: SDA 10, SCK 13, MOSI 11, MISO 12, RST 9, 3.3V; servo pin 6, LED pin 7.
