# ESP32: WiFi'ye bağlanıp web sayfası çekme
kategori: ESP32
zorluk: Orta

ESP32 simülatörün sanal WiFi ağına (`HomeWiFi`, parola `12345678`) bağlanır, IP ve MAC adresini yazar, ardından `HTTPClient` ile `http://example.com/` sayfasını çeker ve başlığını seri monitöre basar. Sanal ağ bilgisayarın internetini kullanır (kartın "İnternete çıkış" ayarı).

D23'teki yeşil LED bağlantı sürdükçe yanar. Çalışırken kartı seçip "WiFi sinyal gücü" kaydırıcısını oynat: RSSI değeri değişir. Kaydırıcıyı -100 dBm'e çekersen erişim noktası menzil dışına çıkar, bağlantı kopar ve LED söner; sinyali geri getirince kart kendiliğinden yeniden bağlanır.

Sketch'teki parolayı değiştirip yanlış parolayla dene: uyarı panelinde ayardaki parolayla karşılaştırma görünür.
