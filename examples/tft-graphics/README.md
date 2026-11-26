# ILI9341 2.8" TFT — grafik demosu
kategori: Ekranlar
zorluk: Zor

`Adafruit_ILI9341` donanım SPI (11/13) ile 240x320 ekranı sürer; D/C pini (9) komut/veri ayrımını, CS (10) cihaz seçimini
yapar. Simülatör CASET/PASET/RAMWR komutlarını ve RGB565 pikselleri işler, MADCTL ile dönmeyi uygular.

- Tüm ekranı silmek 150 KB'lık SPI trafiği demektir (AVR'de ~0,3 s); döngüde yalnızca değişen bölge yeniden çizilir.
- Modülün LED pini arka ışıktır; bağlı değilse ekran karanlık görünür.
