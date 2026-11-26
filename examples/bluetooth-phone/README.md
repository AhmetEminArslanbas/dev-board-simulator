# Bluetooth: telefondan LED kontrolü (HC-06)
kategori: Kablosuz
zorluk: Orta
Uno'ya bağlı HC-06 modülüne sanal bir telefon bağlanır. Telefon "ON" / "OFF" yazınca pin 8'deki LED yanar ya da söner; Uno cevabı ("LED ON") telefona geri yollar.

Telefon (`bt-phone`) açılışın yaklaşık 1. saniyesinde, PIN'i (1234) aynı olan ve menzildeki (~10 m) HC-06'ya otomatik bağlanır; bağlanınca `autoSend` özelliğindeki metni ("ON") bir kez yollar. Simülasyon çalışırken telefonu seç, özellik panelindeki kutuya "OFF" yazıp Gönder'e bas; alınan son satırlar telefonun ekranında görünür. Her gönderilen metnin sonuna satır sonu (\n) eklenir.

HC-06 RXD girişi 3,3 V mantıktır: Uno'nun TX'i 1 kΩ + 2 kΩ bölücüyle (r1, r2) 3,3 V'a indirilir. Bölücüyü çıkarırsan "RXD pini 5 V görüyor" bilgisi çıkar. Telefonun "Ek mesafe" kaydırıcısını 10 m'nin üstüne çıkarırsan bağlantı kopar.

HC-06 AT komutları yalnız bağlı değilken çalışır ve satır sonu olmadan gönderilir: `AT` → `OK`, `AT+NAMEdrone` → `OKsetname`, `AT+PIN4321` → `OKsetPIN`, `AT+BAUD4` → `OK9600`.

Başsız çalıştırma: `npm run sim -- run examples/bluetooth-phone --until 3s --expect "LED ON"`
