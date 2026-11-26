# ESP32 DevKit V1: 8 LED'lik NeoPixel şerit — gökkuşağı (RMT)
kategori: ESP32
zorluk: Orta

Şeridin DIN ucu GPIO4'e bağlıdır. ESP32'de `Adafruit_NeoPixel` bitleri RMT çevre birimiyle üretir: her bit bir RMT sembolüdür
(1: ~0,7 µs HIGH, 0: ~0,35 µs HIGH) ve sembol listesi QEMU'dan simülatöre aktarılıp GPIO4'te gerçek zamanlamayla oynatılır.
Şerit 5 V ister ve VIN'den beslenir; ESP32'nin 3.3 V veri sinyali girişte HIGH sayılır.

- Tek bir LED için kütüphanesiz `rgbLedWrite(pin, r, g, b)` (eski adı `neopixelWrite`) da RMT kullanır.
- Parlaklık `setBrightness(60)` ile düşük tutuldu; tam beyazda her LED ~60 mA çeker.
- Gerçek devrede DIN hattına 330 Ω direnç, besleme uçlarına 1000 µF kondansatör koy; mümkünse 3.3 V → 5 V seviye dönüştürücü kullan.
