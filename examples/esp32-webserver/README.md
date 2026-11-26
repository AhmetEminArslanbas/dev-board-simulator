# ESP32: web sunucusu (LED ve potansiyometre)
kategori: ESP32
zorluk: Zor

ESP32 sanal WiFi'ye bağlanır ve 80 numaralı portta bir `WebServer` açar. Sayfa potansiyometrenin değerini gösterir ve D23'teki LED'i yakıp söndüren bağlantılar içerir.

Kart bağlanınca uyarı panelinde `http://127.0.0.1:<port>/` biçiminde bir adres görünür: simülatör kartın 80 numaralı portunu bu bilgisayardaki boş bir porta yönlendirir. Bu adresi tarayıcıda aç; "Yak"a tıklayınca devredeki LED yanar. Seri monitörde kartın gördüğü istemci adresi yazar (istekler sanal ağın ağ geçidi 192.168.1.1 üzerinden gelir).

Bu örnekte kartın "İnternete çıkış" ayarı kapalı: kart dışarıya bağlanamaz, ama yönlendirilen web sunucusu yine çalışır.
