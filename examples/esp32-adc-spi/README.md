# ESP32 DevKit V1: potansiyometre (ADC) + MAX7219 8x8 matris (SPI)
kategori: ESP32
zorluk: Orta

Gerçek ESP32 yazılımı QEMU içinde çalışır. Potansiyometre 3V3 ile GND arasında, orta ucu GPIO34'te (ADC1_CH6); `analogRead` değeri ve `analogReadMilliVolts` gerilimi seri porta yazılır. Değer MAX7219 matrisinde alttan dolan bir çubuk olarak çizilir: matris VSPI'ye bağlıdır (CLK=GPIO18, DIN=GPIO23, CS=GPIO5) ve `SPI.transfer` baytları köprü üzerinden simülatördeki modüle gider.

ESP32 ADC'si varsayılan 11 dB zayıflatmada yaklaşık 0–3.1 V ölçer: potansiyometre en üste yaklaştıkça okuma 4095'te kalır (gerçek kartta da böyledir). MAX7219 modülü 5 V ister ve VIN'den beslenir; 3.3 V lojik sinyaller girişlerinde HIGH sayılır.
