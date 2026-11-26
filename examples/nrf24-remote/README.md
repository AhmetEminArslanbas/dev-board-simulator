# nRF24L01 uzaktan kumanda (iki Uno)
kategori: Kablosuz
zorluk: Zor
Vericide (tx) butona basınca alıcıdaki (rx) LED durumu değişir (aç/kapat) ve seri çıktıya yazılır; ayrıca verici her saniye bir "kalp atışı" paketi yollar.

Paket kaybını görmek için: simülasyon çalışırken vericinin nRF24 modülünü seç ve "Ek mesafe" kaydırıcısını artır (0–2000 m), ya da parçaları tuvalde birbirinden uzaklaştır (1 px = 1 cm, yeni konum simülasyon yeniden başlatılınca geçerli olur). PA_LOW (−12 dBm) ve 1 Mbps ile bağlantı yaklaşık 15–20 m'de kopmaya başlar: vericinin seri çıktısı "ACK YOK (MAX_RT)" yazar, alıcı paket görmez. Mesafe azalınca bağlantı kendiliğinden geri gelir. Modüllerin üzerindeki etiket gönderilen/alınan/kaybolan paket sayısını ve son RSSI değerini gösterir.

Başsız çalıştırma (buton basılmaz, yalnız kalp atışı): `npm run sim -- run examples/nrf24-remote --until 3s`
