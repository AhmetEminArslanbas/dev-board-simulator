# ESP32 Bluetooth Classic: telefondan LED kontrolü
kategori: ESP32
zorluk: Orta
Klasik ESP32 `BluetoothSerial` ile "ESP32-Sim" adıyla görünür; sanal telefon (`bt-phone`) açılışın yaklaşık 1. saniyesinde PIN'i (1234) eşleştiği için bağlanır ve `autoSend` özelliğindeki "on" komutunu yollar. ESP32 D23'teki LED'i yakar ya da söndürür, cevabı ("LED is on") hem telefona hem seri porta yazar. Telefonun panelinden "off" yazıp Gönder'e basarak LED'i söndürebilirsin.

PIN: sketch `SerialBT.setPin(...)` çağırmazsa 1234 sayılır. Telefonun PIN özelliğini değiştirirsen bağlantı kurulmaz ve uyarılar panelinde PIN uyuşmazlığı çıkar. Menzil yaklaşık 10 m'dir: ESP32'nin "ESP-NOW / Bluetooth ek mesafe" kaydırıcısını artırırsan ya da telefonu uzaklaştırırsan bağlantı kopar ve sketch "Phone disconnected" yazar.

ESP32 master olarak HC-05/HC-06'ya da bağlanabilir: `SerialBT.begin("ad", true)` sonra `SerialBT.connect("linvor")` (HC-06'nın varsayılan adı) ya da adres ile `connect(adres)`. ESP32-C3 Bluetooth Classic desteklemez; orada `begin()` false döner.

Başsız çalıştırma: `npm run sim -- run examples/esp32-bluetooth-serial --until 6s --expect "LED on"`
