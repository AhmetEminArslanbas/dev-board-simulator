# LoRa bağlantısı (iki Uno + SX1276 / RA-02)
kategori: Kablosuz
zorluk: Zor
Verici (tx) her 0,7 saniyede "paket N" yollar; alıcı (rx) metni ve RSSI/SNR değerlerini seri porta yazar. Frekans 433 MHz, yayılma faktörü SF9, bant genişliği 125 kHz (sandeepmistry `LoRa` kütüphanesi, ilk derlemede otomatik kurulur).

Denemeler:
- Vericinin sketch'inde `SPREADING_FACTOR` değerini 12 yap: paket havada ~0,12 s yerine ~1 s kalır (verici "havada ... ms" yazar), alıcıda da aynı değer olmazsa hiçbir şey alınmaz.
- Simülasyon çalışırken vericinin modülünü seç ve "Ek mesafe" kaydırıcısını artır: SF7 yaklaşık 60 km'den, SF9 yaklaşık 110 km'den sonra alamaz; SF12 kaydırıcının sonunda (200 km) bile alır (açık arazi, yol kaybı üsteli 2,4). Alıcı kopunca seri porta bir şey yazılmaz; modül etiketinde "kayip" sayısı artar.
- SX1276 çipi 3,3 V ile çalışır. 5 V'a bağlarsan uyarı çıkar; gerçek donanımda NSS, SCK ve MOSI hatları için seviye çevirici ya da 1 kΩ + 2 kΩ bölücü gerekir (simülasyon doğrudan bağlantıyı bilgi mesajıyla geçirir).

Başsız çalıştırma: `npm run sim -- run examples/lora-link --until 3s --expect "alindi: paket"`
