# ESP32 BLE UART: telefona sensör bildirimi, telefondan LED komutu
kategori: ESP32
zorluk: Zor
ESP32 `BLEDevice` ile "ESP32-Sim-BLE" adıyla reklam yapar ve Nordic UART Service (NUS) sunar. Sanal telefon (`ble-phone`) en yakın reklam yapan cihaza bağlanır, TX karakteristiğine (notify) otomatik abone olur ve her saniye gelen potansiyometre değerini ("pot=2048") ekranında gösterir. Telefonun özellik panelindeki "Yaz" kutusuna `led on` ya da `led off` yazıp Gönder'e basınca RX karakteristiğine yazılır ve D23'teki LED yanar ya da söner.

Bağlantı kopunca (telefonu ek mesafe kaydırıcısıyla uzaklaştır) sketch `onDisconnect` içinde reklamı yeniden başlatır; bunu yapmazsan ESP32 bir daha bulunmaz ve uyarılar panelinde açıklaması çıkar. Varsayılan MTU 23 olduğu için bir bildirim en çok 20 bayt taşır; daha uzun veri için `BLEDevice::setMTU(517)` çağır. "Oku" kutusuna karakteristik UUID'si (ör. `2a37`) ya da `*` yazarak okunabilir karakteristikleri okuyabilirsin.

ESP32 ve ESP32-C3 aynı kütüphaneyi kullanır; yalnızca sunucu (peripheral) rolü vardır, `BLEScan`/`BLEClient` yoktur.

Başsız çalıştırma: `npm run sim -- run examples/esp32-ble-uart --until 6s --expect "BLE ready"`
