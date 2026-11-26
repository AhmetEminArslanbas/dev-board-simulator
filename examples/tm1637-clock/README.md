# TM1637 — dakika:saniye sayacı
kategori: Ekranlar
zorluk: Kolay

4 haneli TM1637 modülü iki telli (CLK + DIO) protokolle sürülür; veri LSB önce gider, her baytın ardından modül 9. saat
darbesinde DIO'yu LOW çekerek ACK verir. `TM1637Display` kütüphanesi `showNumberDecEx` ile haneleri ve iki noktayı yazar.

- Kütüphane hattı yüksek bırakmak için pini girişe alır; bu yüzden modülde CLK/DIO üzerinde pull-up dirençleri vardır
  (simülatör de bunları modeller).
- Parlaklık 0-7 arasıdır (`setBrightness`).
