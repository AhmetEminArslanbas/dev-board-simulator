# Raspberry Pi Pico: yanıp sönen LED, OLED ve buton
kategori: Pico
zorluk: Kolay

Pico'nun yerleşik LED'i (GP25) saniyede bir yanıp söner. SSD1306 OLED (I2C0, GP4/GP5) çalışma süresini ve buton (GP14, dahili pull-up) sayısını gösterir; sayı USB seri porttan da yazılır.

Pico mantık seviyesi 3.3 V'tur: OLED `3V3` hattından beslenir, 5 V'luk bir çıkışı GPIO'ya bağlama. İşlemci hızı özelliği (`clockMHz`) simülasyonu hızlandırmak için düşürülmüştür; 125 yapınca gerçek Pico hızına çıkar ama simülasyon gerçek zamandan yavaş çalışır.
