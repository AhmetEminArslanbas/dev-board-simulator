# ESP32 DevKit V1: LED yakıp söndürme + buton (GPIO köprüsü)
kategori: ESP32
zorluk: Kolay

Gerçek ESP32 yazılımı QEMU içinde çalışır; GPIO'lar köprü üzerinden devreye bağlıdır. D23'teki LED 500 ms aralıkla yanıp söner. D4'teki buton `INPUT_PULLUP` ile okunur (basınca LOW); her basış `attachInterrupt(..., FALLING)` ile sayılır ve seri monitöre `presses=N` yazılır.