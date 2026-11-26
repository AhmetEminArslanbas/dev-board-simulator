# ESP32 DevKit V1: I2C LCD 16x2 (Wire köprüsü)
kategori: ESP32
zorluk: Orta

Gerçek ESP32 yazılımı QEMU içinde çalışır; `Wire` işlemleri köprü üzerinden simülatördeki I2C cihazlarına gider. LCD sırt kartı (PCF8574, adres 0x27) SDA=GPIO21, SCL=GPIO22'ye bağlıdır; ilk satırda "Merhaba ESP32", ikinci satırda geçen saniye yazar.

LCD modülü 5 V ister ve VIN'den beslenir. Sırt kartındaki 4.7 kΩ pull-up'lar SDA/SCL'yi 5 V'a çektiği için simülatör ESP32 pinlerinde aşırı gerilim uyarısı verir: bu gerçek kartta da geçerli bir risktir. Gerçek devrede SDA/SCL için çift yönlü bir seviye dönüştürücü (ör. BSS138'li modül) kullan.
