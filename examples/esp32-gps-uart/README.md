# ESP32 DevKit V1: NEO-6M GPS (Serial2, 9600 baud)
kategori: ESP32
zorluk: Orta

GPS modülünün TX ucu ESP32'nin RX2 pinine (GPIO16), RX ucu TX2 pinine (GPIO17) bağlıdır. `Serial2.begin(9600, SERIAL_8N1, 16, 17)`
UART2'yi bu pinlere yönlendirir; modül saniyede bir GPGGA, GPGSA, GPGSV ve GPRMC cümlesi gönderir ve sketch her satırı seri
monitöre aktarır. Konum, uydu sayısı ve fix durumu modülün özelliklerinden değiştirilebilir.

- Baud hızı modülünkiyle aynı olmalı (NEO-6M: 9600); farklı hızda satırlar bozuk karakterlerle gelir.
- Modül 3V3'ten beslenir: TX çıkışı 3.3 V'tur, ESP32 pinleri 5 V toleranslı değildir.
- Ayrıştırma için TinyGPSPlus kütüphanesi kullanılabilir (`gps.encode(Serial2.read())`).
