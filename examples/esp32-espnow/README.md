# ESP-NOW: iki ESP32 arasında kablosuz veri
kategori: ESP32
zorluk: Zor
Gönderici (`sender`) potansiyometre değerini (D34) her 100 ms'de bir ESP-NOW ile alıcıya (`receiver`) yollar; alıcı değeri seriye yazar ve LED'in (D23) parlaklığını PWM ile ayarlar. Gönderici her paketin sonucunu seriye "Delivery: OK/FAIL" olarak yazar.

Alıcının MAC adresi sketch'e sabit yazılıdır (`24:0A:C4:AC:66:70`): simülatördeki MAC'ler parça kimliğinden türetilir, bu yüzden parçanın kimliği `receiver` kalmalıdır. Alıcı kendi MAC'ini açılışta seriye de yazar.

Menzil dışını görmek için: simülasyon çalışırken bir ESP32'yi seç ve "ESP-NOW ek mesafe" kaydırıcısını artır (0–2000 m); gönderici "Delivery: FAIL" yazar, LED donar ve uyarılar panelinde mesafe ile sinyal gücü görünür. Kartları tuvalde birbirinden uzaklaştırmak da aynı etkiyi verir.

Başsız çalıştırma: `npm run sim -- run examples/esp32-espnow --until 3s`
