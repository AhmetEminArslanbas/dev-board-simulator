# GPS kaydedici — NEO-6M + SD kart
kategori: Sensörler
zorluk: Zor

NEO-6M her saniye NMEA cümleleri yollar (SoftwareSerial pin 3, 9600 baud); sketch `$GPGGA` ve `$GPRMC` cümlelerini SD karttaki `GPS.TXT` dosyasına ekler. Özellik panelinde GPS'in enlem/boylam/hız/uydu değerlerini ve "fix" kutusunu çalışırken değiştir (fix kapalıyken cümleler boş alanlarla gelir). SD kart modülünü seçince özellik panelinde kök dizindeki dosyalar ve boyutları görünür. SD: CS 4, SCK 13, MOSI 11, MISO 12; kart içeriği simülasyon durunca silinir.
