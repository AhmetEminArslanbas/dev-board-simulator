# 433 MHz uzaktan kumanda (FS1000A verici + XY-MK-5V alıcı, RCSwitch)
kategori: Kablosuz
zorluk: Zor
Verici Uno her saniye RCSwitch ile 24 bitlik bir kod yollar (5393 = LED yansın, 5396 = LED sönsün); alıcı Uno kodu çözer, seri porta yazar ve LED'i sürer. `RCSwitch` kütüphanesi (rc-switch) ilk derlemede otomatik kurulur.

Gerçekçi davranışlar:
- Verici DATA pini HIGH iken taşıyıcı açılır; alıcı kenarları ~100 µs gecikmeyle DATA çıkışında üretir.
- Taşıyıcı yokken alıcının çıkışı rastgele gürültü darbeleri verir (alıcı etiketinde "gurultu"); gönderim aralarında da görürsün. RCSwitch bu gürültüyü kod olarak okumaz.
- Menzil, 5 V beslemede açık alanda yaklaşık 100 m. Simülasyon çalışırken vericiyi seç ve "Ek mesafe" kaydırıcısını artır: menzil dışında alıcı hiçbir kodu çözemez, yalnız gürültü görür. Verici gerilimi düşerse (3 V) menzil de kısalır.
- FS1000A 3-12 V ile çalışır; alıcı için en az 3 V gerekir.

Başsız çalıştırma: `npm run sim -- run examples/rf433-remote --until 3s --expect "alindi: 5393"`
