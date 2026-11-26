# NeoPixel halka — gökkuşağı (WS2812B, 16 LED)
kategori: Ekranlar
zorluk: Orta

16 LED'lik halka Arduino'nun 6 numaralı pininden tek telle sürülür. `Adafruit_NeoPixel` her LED için 24 bit (GRB)
gönderir; simülatör DIN üzerindeki darbe genişliğinden (0 ≈ 0,35 µs, 1 ≈ 0,7 µs) bitleri çözer ve 50 µs LOW sonrasında
renkleri uygular.

- Parlaklık `setBrightness(40)` ile düşük tutuldu: tam beyazda her LED ~60 mA çeker, 16 LED USB'nin 500 mA sınırını aşar.
- Gerçek devrede DIN hattına 330 Ω direnç ve besleme uçlarına 1000 µF kondansatör koy.
- Halkayı zincirlemek için DOUT pinini sonraki halkanın DIN pinine bağla.
