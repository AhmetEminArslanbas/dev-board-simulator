# Arduino Eğitim Görevleri: Butondan LoRa'ya

Tüm görevler **Geliştirici Kart Simülatörü** (Dev Board Simulator) üzerinde yapılacak, gerçek donanım gerekmez. Simülatörde yanlış bağlantı bir şey yakmaz; korkmadan deneyin, bozun, tekrar kurun.

Belge üç kısımdan oluşur:
1. **Simülatörü kullanma:** ekranda ne nerede, nasıl parça eklenir, nasıl tel çekilir.
2. **Temel kavramlar sözlüğü:** görevlerde geçen terimlerin açıklaması. Bir terimi anlamadığınızda önce buraya bakın.
3. **Görevler:** 50 görev ve bir bitirme projesi. Her görevde parçalar, öğrenilecek kavramlar, bağlantılar, adım adım yapılış ve görevin tamam sayılması için gerekenler yazıyor.

---

# KISIM 1 — Simülatörü kullanma

## Ekranın bölümleri

- **Üst çubuk:**
  - `Yeni…` → boş bir proje başlatır. Açılan listeden kartı seçersiniz (görevlerde hep **Arduino Uno**).
  - `Örnekler… ▾` → hazır örnek projeleri açar. Örnekler listede başlıklarıyla görünür; görevlerde kod adıyla verilen kimlikleri (örneğin `button-led`) aramada kullanabilirsiniz.
  - `Aç` / `Kaydet` → projeyi bir klasörden açar ya da klasöre kaydeder.
  - `▶ Derle ve Çalıştır` → kodu derler ve simülasyonu başlatır.
  - `⏹ Durdur` → simülasyonu durdurur ve düzenleme moduna döner.
- **Parça listesi:** Kategorilere ayrılmıştır (Kartlar, Temel, Giriş, Sensör, Çıkış, Ekran, Kablosuz). Üstteki `Parça ara…` kutusuna parçanın adını yazarak da bulabilirsiniz. Parçaya tıklayınca devreye eklenir.
- **Devre alanı (tuval):** Parçaların ve tellerin durduğu yer.
- **Kod editörü:** Arduino kodunu yazdığınız yer. Devrede birden fazla kart varsa üstte her kart için ayrı bir sekme olur.
- **Alt sekmeler:**
  - `Seri Monitör` → Arduino'nun `Serial.print` ile yazdıklarını gösterir. Alttaki kutudan Arduino'ya yazı da gönderebilirsiniz.
  - `Uyarılar` → devrede bir sorun varsa burada yazar: ne olduğu ve ne yapmanız gerektiği.

## Devre alanında fare ve klavye

| Ne yapmak istiyorsunuz | Nasıl |
|---|---|
| Tel çekmek | Bir pine tıklayın, sonra bağlanacağı diğer pine tıklayın |
| Teli silmek | Tele sağ tıklayın ya da teli seçip `Delete` tuşuna basın |
| Teli başka pine taşımak | Önce teli seçin, sonra ucunu tutup başka bir pine sürükleyin |
| Parçayı taşımak | Parçayı sürükleyin |
| Parçayı döndürmek | Parçayı seçip `R` tuşuna basın |
| Parçayı silmek | Parçayı seçip `Delete` tuşuna basın |
| Parça ayarlarını görmek | Parçaya tıklayın; özellik paneli açılır |

**Önemli:**
- Parça eklemek ve tel çekmek için simülasyon **durmuş** olmalıdır. Çalışırken parça listesi kapanmaz, soluklaşır.
- Bir parçaya tıklayınca açılan panelde parçanın açıklaması, pinlerinin ne işe yaradığı ve örnek kodu bulunur. Bir sensörü ilk kez kullanırken **önce bu açıklamayı okuyun**.
- Simülasyon çalışırken sensörlerin değerleri kaydırıcılarla değiştirilebilir (mesafe, sıcaklık, ışık, nem…). Gerçek hayatta elinizi sensöre yaklaştırmak ya da ortamı ısıtmak yerine bu kaydırıcıyı kullanırsınız.
- Pin adları parçanın üzerinde yazar. Fareyi bir pinin üstüne getirince adı görünür.

## Kütüphaneler

Kütüphane, başkasının yazdığı ve bir modülü kullanmayı kolaylaştıran hazır koddur. Kodun en üstüne `#include <LiquidCrystal_I2C.h>` gibi bir satır yazmanız yeterlidir; simülatör ilk derlemede kütüphaneyi kendisi indirip kurar (bunun için o an internet bağlantısı gerekir).

## Projeyi kaydetme düzeni

Her görevi ayrı bir klasöre kaydedin: `takim/<isminiz>/gorev-01/`, `gorev-02/` … Kaydettiğinizde klasöre iki dosya yazılır:
- `diagram.json` → devre (parçalar ve teller)
- `sketch.ino` → kod (iki kartlı projelerde her kartın kendi dosyası olur, örneğin `tx.ino` ve `rx.ino`)

---

# KISIM 2 — Temel kavramlar sözlüğü

## Elektrik

- **Gerilim (voltaj, V):** Elektriği iten "basınç". Su borusundaki basınca benzer. Arduino Uno 5 V ile çalışır; bazı modüller 3,3 V ile çalışır.
- **Akım (amper, A):** Bir telden geçen elektriğin miktarı. Borudan akan suyun miktarına benzer. Küçük değerler için miliamper (mA) kullanılır: 1 A = 1000 mA.
- **Direnç (ohm, Ω):** Akıma karşı koyma. Borudaki daralmaya benzer. 1 kΩ = 1000 Ω.
- **Ohm yasası:** `V = I × R` (gerilim = akım × direnç). Bir LED için ne kadar direnç gerektiğini bununla hesaplarız.
- **GND (toprak, eksi):** Devrenin 0 V noktası. **Bütün parçaların GND'si birbirine bağlı olmalıdır.** Bağlı değilse parçalar birbirinin sinyalini anlayamaz.
- **VCC / 5V / 3.3V:** Modüllerin besleme (artı) ucu. Modülü hangi gerilim istiyorsa ona bağlanır.
- **Devre:** Elektriğin artıdan çıkıp parçalardan geçerek GND'ye döndüğü kapalı yol. Yol bir yerden açıksa akım geçmez.
- **Kısa devre:** Artı ile GND'nin arada direnç olmadan doğrudan birleşmesi. Çok büyük akım çeker; gerçek hayatta kartı yakar.

## Parçalar

- **LED:** Işık veren diyot. Yönü vardır: **uzun bacak anot (+)**, **kısa bacak katot (−)**. Ters bağlanırsa yanmaz. Mutlaka bir dirençle seri bağlanır, yoksa aşırı akım çeker.
- **Seri bağlama:** Parçaları uç uca, tek bir yol üzerinde bağlamak (pin → direnç → LED → GND).
- **Paralel bağlama:** Parçaları yan yana, aynı iki noktanın arasına bağlamak.
- **Buton:** Basılınca iki ucunu birbirine bağlayan anahtar.
- **Potansiyometre:** Çevrilebilir direnç (ses düğmesi gibi). Üç bacağı vardır: iki kenar ucu 5V ve GND'ye, orta ucu Arduino'nun analog pinine bağlanır. Çevirdikçe orta uçtaki gerilim 0 ile 5 V arasında değişir.
- **Sensör:** Fiziksel bir şeyi (sıcaklık, ışık, mesafe…) ölçüp elektrik sinyaline çeviren parça.
- **Aktüatör:** Elektrik sinyalini harekete ya da etkiye çeviren parça (motor, servo, buzzer, röle).
- **Modül:** Bir sensörün ya da çipin, gerekli küçük parçalarıyla birlikte hazır bir kart üzerine yerleştirilmiş hâli.
- **Röle:** Arduino'nun küçük bir sinyaliyle büyük bir yükü (lamba, pompa, ısıtıcı) açıp kapatan elektrikli anahtar.

## Arduino ve programlama

- **Mikrodenetleyici:** Tek bir çipin içinde işlemci, bellek ve giriş/çıkış pinleri olan küçük bilgisayar. Arduino Uno'daki çip ATmega328P'dir.
- **Pin:** Kartın kenarındaki bağlantı noktası. Uno'da dijital pinler 0–13, analog pinler A0–A5'tir.
- **Sketch:** Arduino programının adı (`.ino` dosyası).
- **Derleme:** Yazdığınız kodun çipin anlayacağı makine koduna çevrilmesi. Kodda yazım hatası varsa derleme başarısız olur ve hata mesajı çıkar.
- **`setup()`:** Kart açılınca **bir kez** çalışan fonksiyon. Pin ayarları burada yapılır.
- **`loop()`:** `setup()`'tan sonra **sonsuza kadar tekrar tekrar** çalışan fonksiyon. Programın asıl işi burada döner.
- **Değişken:** Bir değeri saklayan, adı olan kutu (`int sayac = 0;`).
- **Sabit (`const`):** Değeri hiç değişmeyen değişken (`const int LED_PIN = 9;`). Pin numaralarını böyle yazmak kodu okunur yapar.
- **Fonksiyon:** Bir işi yapan, adı olan kod bloğu. Tekrar eden işleri fonksiyona koyarız.
- **Dizi:** Aynı türden birden çok değeri sırayla tutan değişken (`int notalar[5] = {262, 294, 330, 349, 392};`).
- **`if` / `else`:** Koşula göre farklı kod çalıştırma.
- **`for`:** Bir işi belirli sayıda tekrarlama.
- **`switch`:** Bir değişkenin değerine göre birçok seçenekten birini çalıştırma.

## Dijital ve analog

- **Dijital sinyal:** Yalnızca iki değeri olan sinyal: `HIGH` (1, yaklaşık 5 V) ya da `LOW` (0, yaklaşık 0 V).
- **`pinMode(pin, OUTPUT)`:** Pini çıkış yapar; Arduino o pinden gerilim verir (LED yakmak için).
- **`pinMode(pin, INPUT)`:** Pini giriş yapar; Arduino o pindeki gerilimi okur (buton okumak için).
- **`digitalWrite(pin, HIGH)`:** Çıkış pinini 5 V yapar. `LOW` 0 V yapar.
- **`digitalRead(pin)`:** Giriş pininin `HIGH` mı `LOW` mu olduğunu okur.
- **Analog sinyal:** 0 ile 5 V arasında her değeri alabilen sinyal (potansiyometre, ışık sensörü).
- **`analogRead(A0)`:** A0 pinindeki gerilimi 0–1023 arasında bir sayı olarak okur. 0 = 0 V, 1023 = 5 V.
- **ADC (analog-dijital çevirici):** Analog gerilimi sayıya çeviren devre. `analogRead` bunu kullanır.
- **PWM (darbe genişlik modülasyonu):** Pini çok hızlı açıp kapatarak "ortalama" bir gerilim elde etme yöntemi. LED'i yarı parlak yakmak ya da motoru yavaş döndürmek için kullanılır. Uno'da yalnızca **3, 5, 6, 9, 10, 11** numaralı pinler (kartta `~` işaretli) PWM yapabilir.
- **`analogWrite(pin, değer)`:** PWM pininden 0–255 arası bir değer verir. 0 = hep kapalı, 255 = hep açık, 127 = yarı yarıya.
- **Yüzen giriş (floating):** Hiçbir yere bağlı olmayan giriş pini. Ortamdaki parazitle rastgele `HIGH`/`LOW` okur.
- **Pull-up direnci:** Giriş pinini bir direnç üzerinden 5 V'a bağlar; böylece pin boştayken `HIGH` okur. `INPUT_PULLUP` yazınca Arduino'nun kendi içindeki pull-up direnci açılır, dışarıdan direnç takmanız gerekmez.
- **Pull-down direnci:** Aynı mantıkla pini GND'ye çeker; boştayken `LOW` okur.
- **Bounce (sıçrama):** Mekanik buton basıldığı anda birkaç milisaniye boyunca hızla açılıp kapanır. Arduino bunu birkaç basış sanabilir.
- **Debounce:** Sıçramayı yok sayma yöntemi. Durum değiştikten sonra kısa bir süre (örneğin 30 ms) yeni değişiklikleri görmezden geliriz.
- **Histerezis:** Açma ve kapama için iki farklı eşik kullanmak (örneğin 300'ün altında aç, 400'ün üstünde kapat). Değer tek eşiğin etrafında gidip gelince çıkışın titremesini önler.

## Zaman

- **`delay(ms)`:** Programı verilen milisaniye kadar **durdurur**. Bu sürede Arduino başka hiçbir şey yapamaz (butonu bile okuyamaz).
- **`millis()`:** Kart açıldığından beri geçen süreyi milisaniye olarak verir. "Son işten bu yana 500 ms geçti mi?" diye bakarak programı durdurmadan zamanlama yaparız. Bu yönteme **bloklamayan (non-blocking) kod** denir.
- **Durum makinesi (state machine):** Programın belirli "durumlar"dan birinde olduğu (örneğin KİLİTLİ, AÇIK, ALARM) ve olaylarla durumdan duruma geçtiği tasarım. Karmaşık davranışları düzenli yazmayı sağlar.

## Haberleşme

- **Seri haberleşme (UART):** İki cihazın tek bir veri teliyle, bitleri sırayla göndererek konuşması. Gönderen tarafın **TX** (transmit, gönderme) pini, alan tarafın **RX** (receive, alma) pinine bağlanır. İki yönlü konuşmak için teller **çapraz** bağlanır: TX → RX, RX → TX.
- **Baud hızı:** Seri haberleşmenin saniyede kaç bit gönderdiği (9600, 115200…). **İki taraf aynı hızı kullanmalıdır.**
- **`Serial`:** Arduino'nun bilgisayarla (Seri Monitör ile) konuştuğu seri port. `Serial.begin(9600)` ile başlatılır.
- **`SoftwareSerial`:** Herhangi iki pini yazılımla seri port gibi kullanmayı sağlayan kütüphane. `Serial`'ı Seri Monitör için boş bırakıp başka bir cihazla konuşmak için kullanılır.
- **Protokol:** İki cihazın nasıl konuşacağına dair kurallar (hangi tel, hangi sıra, hangi hız).
- **I2C:** İki telli haberleşme protokolü: **SDA** (veri) ve **SCL** (saat). Aynı iki tele birçok cihaz bağlanabilir; her cihazın bir **adresi** vardır (örneğin LCD 0x27). Uno'da SDA = **A4**, SCL = **A5**.
- **Adres (0x27 gibi):** I2C'de her cihazın numarası. `0x` ile başlayan sayılar onaltılık (hex) yazımdır: 0x27 = 39.
- **SPI:** Dört telli, hızlı haberleşme protokolü: **SCK** (saat), **MOSI** (Arduino'dan cihaza veri), **MISO** (cihazdan Arduino'ya veri), **CS / SS / NSS** (cihaz seçme). Her cihazın ayrı bir CS teli olur. Uno'da SCK = 13, MISO = 12, MOSI = 11.
- **1-Wire:** Tek telden hem veri hem besleme taşıyabilen protokol. Her cihazın fabrikada verilmiş 64 bitlik benzersiz adresi vardır.
- **Bit / bayt:** Bit, 0 ya da 1 olan en küçük veri birimidir. Bayt 8 bittir ve 0–255 arası bir sayı tutar.
- **Paket:** Tek seferde gönderilen, başı ve sonu belli veri grubu.
- **Checksum (sağlama toplamı):** Paketin sonuna eklenen, paketteki verilerden hesaplanan kontrol sayısı. Alıcı aynı hesabı yapar; sonuç tutmazsa paketin yolda bozulduğunu anlar.
- **XOR:** İki sayının bitlerini karşılaştıran işlem (C'de `^`). Checksum hesaplamada sık kullanılır.
- **ACK (onay):** Alıcının "paketini aldım" diye gönderdiği kısa cevap.
- **Binary (ikili) veri:** Sayıları metin olarak ("2345") değil, doğrudan bayt olarak göndermek. Daha kısa ve hızlıdır.
- **NMEA:** GPS modüllerinin konum bilgisini gönderdiği metin formatı (`$GPGGA,...` gibi satırlar).

## Kablosuz ve LoRa

- **RF (radyo frekansı):** Kablosuz haberleşmede kullanılan radyo dalgaları.
- **Frekans (MHz):** Radyo dalgasının saniyedeki titreşim sayısı. LoRa modülümüz 433 MHz kullanır. **Verici ve alıcı aynı frekansta olmalıdır.**
- **Menzil:** Bağlantının kopmadan çalıştığı en uzak mesafe.
- **LoRa:** Çok az enerjiyle çok uzağa (kilometrelerce) küçük paketler gönderebilen kablosuz teknoloji. Bunun karşılığında yavaştır.
- **SX1276 (RA-02):** SPI ile bağlanan LoRa çipi/modülü. Tüm ayarları kodla yapılır.
- **E32:** İçinde LoRa çipi olan, Arduino'ya UART (seri port) ile bağlanan hazır modül. Ona yazdığınız baytları karşıya gönderir.
- **RSSI:** Alınan sinyalin gücü, dBm cinsinden. Negatif bir sayıdır; sıfıra ne kadar yakınsa sinyal o kadar güçlüdür (−40 çok iyi, −120 çok zayıf).
- **SNR:** Sinyalin gürültüye oranı, dB cinsinden. Büyük olması iyidir. LoRa, SNR negatifken bile çalışabilir.
- **SF (spreading factor, yayılma faktörü):** LoRa'nın 7 ile 12 arasında bir ayarı. SF büyüdükçe menzil artar ama veri yavaşlar ve paket havada daha uzun kalır.
- **BW (bandwidth, bant genişliği):** Sinyalin kapladığı frekans aralığı (125 kHz, 250 kHz…). Genişledikçe veri hızlanır, menzil azalır.
- **Havada kalma süresi (airtime):** Bir paketin gönderilmesinin sürdüğü zaman.
- **Telemetri:** Uzaktaki bir sistemin ölçümlerini (sıcaklık, konum…) düzenli olarak merkeze göndermesi.
- **Yer istasyonu:** Telemetriyi alan ve uzaktaki sisteme komut gönderen taraf.

---

# KISIM 3 — Görevler

**Kurallar**
- Görevleri sırayla yapın. Her görev öncekinde öğrendiklerinizi kullanır.
- Bir görev ancak "Tamam sayılması için" maddelerinin hepsi simülatörde görünüyorsa ve `Uyarılar` sekmesinde kırmızı uyarı yoksa bitmiş sayılır.
- **Görev 11'den itibaren** `loop()` içinde uzun `delay()` kullanmak yasak; zamanlamayı `millis()` ile yapın.
- Takılırsanız sırasıyla: `Uyarılar` sekmesini okuyun → parçaya tıklayıp açıklamasını okuyun → bu belgedeki sözlüğe bakın → görevde adı geçen hazır örneği açıp inceleyin. Örneği inceleyebilirsiniz ama kodunu kopyalamayın.

---

## BÖLÜM 0 — Simülatörü tanıma

### Görev 1 — Hazır bir örneği çalıştırın
**Öğrenilecek:** simülatörün ekranı, çalıştırma, Seri Monitör

**Görev:** **Buton + potansiyometre + LED (PWM)** (`button-led`) örneğini açın, çalıştırın ve devrenin ne yaptığını anlayın.

**Nasıl yapılır:**
1. Üst çubuktan `Örnekler… ▾` listesini açın ve **Buton + potansiyometre + LED (PWM)** örneğini seçin (listedeki örnekler başlıklarıyla görünür; `button-led` kimliği aramada işe yarar).
2. Devreye bakın: Uno, bir buton, bir potansiyometre, bir LED ve bir direnç var. Her telin hangi pinden hangi pine gittiğini takip edin.
3. Kod editöründeki kodu okuyun. Anlamadığınız komutları Kısım 2'deki sözlükte bulun.
4. `▶ Derle ve Çalıştır` düğmesine basın. Birkaç saniye "Derleniyor…" yazar, sonra simülasyon başlar.
5. Butona tıklayın, potansiyometreyi çevirin ve LED'e ne olduğuna bakın.
6. Alttan `Seri Monitör` sekmesini açın ve akan yazıları okuyun.
7. `⏹ Durdur` ile simülasyonu durdurun.

**Tamam sayılması için:**
- LED'in butona ve potansiyometreye nasıl tepki verdiğini kendi cümlelerinizle anlatabiliyorsunuz.
- Seri Monitör'de akan yazıların koddaki hangi satırdan geldiğini gösterebiliyorsunuz.

### Görev 2 — Hataları tanıyın
**Öğrenilecek:** derleme hatası, devre uyarısı

**Görev:** Kodu ve devreyi bilerek bozun, simülatörün verdiği mesajları okuyun.

**Nasıl yapılır:**
1. **Buton + potansiyometre + LED (PWM)** (`button-led`) örneği açıkken koddaki herhangi bir satırın sonundaki `;` işaretini silin.
2. `▶ Derle ve Çalıştır` düğmesine basın. Derleme başarısız olur ve bir hata mesajı çıkar.
3. Mesajdaki satır numarasını bulun. Hatanın gerçekte bir önceki satırda olabileceğine dikkat edin (eksik `;` genellikle bir sonraki satırda fark edilir).
4. `;` işaretini geri koyun ve tekrar çalıştırın.
5. Simülasyonu durdurun. Devreden LED'in GND'ye giden telini silin (tele sağ tık).
6. Tekrar çalıştırın ve `Uyarılar` sekmesine bakın. Ne yazdığını not edin.
7. Teli geri bağlayın.

**Tamam sayılması için:**
- **Derleme hatası** (kod yanlış, program hiç çalışmıyor) ile **devre uyarısı** (program çalışıyor ama bağlantı yanlış) arasındaki farkı anlatabiliyorsunuz.

---

## BÖLÜM 1 — LED ve buton (dijital çıkış ve giriş)

### Görev 3 — Karttaki LED'i yakıp söndürün (Blink)
**Parçalar:** Arduino Uno
**Öğrenilecek:** `setup()`, `loop()`, `pinMode`, `digitalWrite`, `delay`

**Görev:** Uno'nun üzerindeki dahili LED'i (13. pine bağlıdır) 1 saniye yanık, 1 saniye sönük olacak şekilde sürekli yakıp söndürün.

**Nasıl yapılır:**
1. `Yeni…` listesinden **Arduino Uno** seçin. Boş bir proje açılır.
2. Kod editörüne programı yazın: `setup()` içinde 13. pini çıkış yapın; `loop()` içinde LED'i yakın, 1 saniye bekleyin, söndürün, 1 saniye bekleyin.
   - Pin numarasını doğrudan yazmak yerine en başta `LED_PIN` adında bir sabit tanımlayın ve her yerde onu kullanın.
   - 1 saniye = 1000 ms'dir.
3. Çalıştırın. Kartın üzerindeki küçük LED'in ("L" yazan) yanıp söndüğünü görün.
4. `delay` sürelerini 200 yapın, tekrar çalıştırın ve farkı görün.
5. Yanık kalma süresi 100 ms, sönük kalma süresi 900 ms olacak şekilde değiştirin.

**Tamam sayılması için:**
- LED düzenli aralıklarla yanıp sönüyor.
- `setup()` ile `loop()` arasındaki farkı açıklayabiliyorsunuz.

### Görev 4 — Harici LED'i dirençle bağlayın
**Parçalar:** Uno, LED, direnç
**Öğrenilecek:** LED'in yönü, seri bağlama, Ohm yasası, GND

**Görev:** 9. pine dışarıdan bir LED bağlayın ve Görev 3'teki gibi yakıp söndürün.

**Bağlantı:**
- Uno pin 9 → direncin bir ucu
- Direncin diğer ucu → LED'in **anot** (uzun bacak, `A`) ucu
- LED'in **katot** (kısa bacak, `C`) ucu → Uno `GND`

**Nasıl yapılır:**
1. Parça listesinden bir LED ekleyin.
2. **Önce direnç olmadan** bağlayın: pin 9 → LED anot, LED katot → GND.
3. Görev 3'teki kodu `LED_PIN = 9` olacak şekilde değiştirip çalıştırın. `Uyarılar` sekmesinde ne yazdığını okuyun.
4. Durdurun. Bir direnç ekleyin, ona tıklayıp özellik panelinden değerini **220 Ω** yapın.
5. LED'i dirençle seri bağlayın (yukarıdaki bağlantı listesi) ve tekrar çalıştırın. Uyarının kaybolduğunu görün.
6. Direnç değerini hesaplayın ve sonucu not edin:
   ```
   Kaynak gerilimi: 5 V
   LED'in üzerinde düşen gerilim: yaklaşık 2 V
   İstediğimiz akım: 15 mA = 0,015 A

   R = (5 − 2) / 0,015 = 200 Ω  →  en yakın standart değer: 220 Ω
   ```
7. LED'i ters bağlayın (anot GND'ye, katot dirence) ve yanmadığını görün. Sonra doğru bağlayın.
8. Direnci 1 kΩ (1000 Ω) yapın ve LED'in daha sönük yandığını görün. Neden olduğunu Ohm yasasıyla açıklayın.

**Tamam sayılması için:**
- LED dirençle doğru bağlı ve yanıp sönüyor, uyarı yok.
- Dirençsiz bağlamanın neden sorun olduğunu açıklayabiliyorsunuz.

### Görev 5 — Trafik ışığı yapın
**Parçalar:** Uno, kırmızı LED, sarı LED, yeşil LED, 3 adet 220 Ω direnç
**Öğrenilecek:** birden fazla çıkışı yönetme, `const` ile pin isimlendirme

**Görev:** Üç LED ile gerçek bir trafik ışığının sırasını yapın:
1. Kırmızı — 3 saniye
2. Kırmızı + sarı — 1 saniye
3. Yeşil — 3 saniye
4. Sarı — 1 saniye
5. Başa dön

**Bağlantı:**
- Pin 8 → direnç → kırmızı LED → GND
- Pin 9 → direnç → sarı LED → GND
- Pin 10 → direnç → yeşil LED → GND
- (Üç LED'in katotlarını aynı GND'ye bağlayabilirsiniz; Uno'da birden fazla GND pini de vardır.)

**Nasıl yapılır:**
1. LED eklerken özellik panelinden rengini seçin.
2. Kodun en başında üç pini `KIRMIZI`, `SARI`, `YESIL` adlı sabitlerle isimlendirin (8, 9, 10).
3. `setup()` içinde üç pini de `OUTPUT` yapın.
4. Işıkları yakıp söndürmeyi kolaylaştırmak için bir fonksiyon yazın: üç parametre alsın (kırmızı, sarı, yeşil yansın mı) ve üç LED'i buna göre ayarlasın.
5. `loop()` içinde bu fonksiyonu kullanarak dört aşamayı sırayla yazın; her aşamadan sonra tablodaki süre kadar bekleyin.

**Tamam sayılması için:**
- Sıra ve süreler doğru.
- Kodun içinde çıplak pin numarası (8, 9, 10) yok, hep isimleri kullanılıyor.

### Görev 6 — Butona basınca LED yansın
**Parçalar:** Uno, buton, LED, 220 Ω direnç
**Öğrenilecek:** `digitalRead`, yüzen giriş, pull-up direnci, `Serial.println`

**Görev:** Butona basılı tutulduğu sürece LED yansın, bırakınca sönsün. Butonun her durum değişikliğini Seri Monitör'e yazın.

**Bağlantı:**
- Butonun bir ucu → pin 2
- Butonun diğer ucu → GND
- Pin 9 → direnç → LED → GND (Görev 4'teki gibi)

**Nasıl yapılır:**
1. Önce yanlış yolu deneyin: pin 2'yi `INPUT` yapın ve `loop()` içinde pin 2'nin okunan değerini 200 ms'de bir Seri Monitör'e yazın (Seri Monitör'ü `setup()` içinde 9600 hızla başlatmayı unutmayın).
2. Çalıştırın ve butona basmadan Seri Monitör'e bakın. Buton bırakıkken pin hiçbir yere bağlı olmadığı için değer kararsızdır (yüzen giriş). `Uyarılar` sekmesine de bakın.
3. `INPUT` yerine `INPUT_PULLUP` kullanın. Artık buton bırakıkken `1` (HIGH), basılıyken `0` (LOW) okunur. **Mantığın ters olduğuna dikkat edin:** basılı = LOW.
4. LED'i butona bağlayın: pin 2 LOW okunuyorsa LED'i yakın, değilse söndürün.
5. Seri Monitör'ü her döngüde doldurmak yerine yalnızca durum **değiştiğinde** yazın. Bunun için bir önceki okunan değeri bir değişkende tutun; yeni okunan değer öncekinden farklıysa LOW için `BASILDI`, HIGH için `BIRAKILDI` yazın ve önceki değeri güncelleyin.
   - **Not:** Uygulamada butonun sıçraması (bounce) varsayılan olarak açıktır; bu yüzden debounce olmadan tek basışta Seri Monitör'e birkaç kez `BASILDI` yazıldığını görmek normaldir (bunu Görev 7'de çözeceksiniz; isterseniz şimdilik butona tıklayıp özellik panelinden bounce ayarını kapatabilirsiniz).

**Tamam sayılması için:**
- LED yalnızca buton basılıyken yanıyor.
- Seri Monitör'de durum değişiminde "BASILDI" / "BIRAKILDI" yazıyor (bounce açıkken tek basışta birkaç kez yazması normaldir; bounce kapatıldığında her basışta bir kez yazar).
- Pull-up direncinin ne işe yaradığını açıklayabiliyorsunuz.

### Görev 7 — Butonla aç/kapa ve debounce
**Parçalar:** Uno, buton, LED, direnç
**Öğrenilecek:** bounce, debounce, `millis()`

**Görev:** Butona her basışta LED'in durumu değişsin (yanıyorsa sönsün, sönükse yansın). Toplam kaç kez basıldığını sayıp Seri Monitör'e yazın.

**Bağlantı:** Görev 6 ile aynı.

**Nasıl yapılır:**
1. Butona tıklayın ve özellik panelinde **bounce** (sıçrama) ayarının açık olduğundan emin olun. Gerçek butonlar sıçrar; bunu simülatörde de görmek istiyoruz.
2. Önce debounce olmadan yazın: Görev 6'daki "durum değişti mi" mantığını kullanın. Durum HIGH'tan LOW'a geçtiğinde (basıldığı an) LED'in durumunu tersine çevirin ve sayacı bir artırın.
3. Çalıştırıp 10 kez basın. Debounce olmadığı için sayacın 10 yerine yaklaşık 30–40'a çıktığını ve LED'in bazen beklediğiniz gibi değişmediğini görün. Bunun sebebi sıçramadır.
4. Debounce ekleyin. Fikir şu: okunan değer değiştiğinde o anın zamanını kaydedin; yeni değeri ancak 30 ms boyunca hiç değişmeden kalırsa "gerçek" durum olarak kabul edin. Bunun için üç bilgi tutmanız gerekir: en son okunan ham değer, kabul edilmiş (kararlı) durum ve değerin en son değiştiği zaman. Kararlı durum LOW'a geçtiği an gerçek bir basıştır: LED'i çevirin, sayacı artırın, Seri Monitör'e yazın.
5. Tekrar 10 kez basın.

**Tamam sayılması için:**
- 10 basışın 10'unda da LED tam bir kez değişiyor ve sayaç tam bir artıyor.
- Debounce kodunun her satırının ne yaptığını açıklayabiliyorsunuz.

### Görev 8 — İki butonla sayaç ve 7 segment gösterge
**Parçalar:** Uno, 2 buton, 7 segment gösterge, 7 adet 220 Ω direnç
**Öğrenilecek:** 7 segment gösterge, dizi, ortak katot / ortak anot

**Görev:** Bir buton sayıyı bir artırsın, diğer buton bir azaltsın. Sayı 0–9 arasında kalsın ve 7 segment göstergede görünsün. 9'dan sonra 0'a, 0'dan önce 9'a dönsün.

**Yeni kavram — 7 segment gösterge:** 7 küçük LED çubuğun (segment) "8" şeklinde dizildiği göstergedir. Segmentler `A`'dan `G`'ye harflerle adlandırılır (A en üstteki yatay çubuk, saat yönünde B, C, D, E, F; G ortadaki çubuk). Hangi segmentleri yakarsanız o rakam görünür. Tüm segmentlerin bir ucu ortak pinlere (`COM.1` / `COM.2`) bağlıdır:
- **Ortak katot:** `COM.1` / `COM.2` → GND; segmenti yakmak için pinine HIGH verilir.
- **Ortak anot:** `COM.1` / `COM.2` → 5V; segmenti yakmak için pinine LOW verilir.
Göstergeye tıklayıp özellik panelinden hangi tip olduğuna bakın.

**Bağlantı:**
- Segment A–G → her biri ayrı bir dirençle → Uno pin 3–9 (A → 3, B → 4, … G → 9)
- `COM.1` / `COM.2` → tipine göre GND ya da 5V
- Artırma butonu → pin 10 ve GND; azaltma butonu → pin 11 ve GND (`INPUT_PULLUP`)

**Nasıl yapılır:**
1. Her rakam için hangi segmentlerin yanacağını 10 satır × 7 sütunluk bir dizide tutun (1 = yanık, 0 = sönük; sütun sırası A, B, C, D, E, F, G). Örneğin 0 için A–F yanık, G sönük; 1 için yalnızca B ve C yanık. Kalanını segment çizimine bakarak siz çıkarın.
2. Bir rakamı gösteren fonksiyon yazın: 7 segmenti bir `for` döngüsüyle dolaşıp dizideki değere göre `digitalWrite` yapsın. Gösterge ortak anot ise değeri tersine çevirin.
3. İki butonu Görev 7'deki debounce yöntemiyle okuyun.
4. Sayıyı artırırken 9'dan sonra 0'a, azaltırken 0'dan sonra 9'a dönmesini sağlayın.

**Tamam sayılması için:**
- İki buton da doğru çalışıyor, göstergedeki rakam her zaman doğru ve tek basışta tek adım ilerliyor.

### Görev 9 — Delay kullanmadan aynı anda iki iş
**Parçalar:** Uno, 2 LED, 2 direnç, buton
**Öğrenilecek:** bloklamayan kod, `millis()` ile zamanlama

**Görev:** Birinci LED 500 ms aralıkla sürekli yanıp sönsün. Aynı anda buton, ikinci LED'i aç/kapa yapsın (Görev 7 gibi). **`delay()` kullanmak yasak.**

**Neden önemli:** `delay(500)` yazdığınızda Arduino yarım saniye boyunca hiçbir şey yapmaz, o sırada butona basılırsa fark etmez. Gerçek projelerde aynı anda birçok iş yapmamız gerekir.

**Bağlantı:**
- Pin 9 → direnç → LED 1 → GND
- Pin 10 → direnç → LED 2 → GND
- Buton → pin 2 ve GND

**Nasıl yapılır:**
1. Önce `delay(500)` ile blink yazıp butonu da aynı `loop()` içine koyun. Butona hızlıca basınca bazı basışların kaçtığını görün.
2. Blink'i `millis()` ile yeniden yazın: LED'in en son ne zaman değiştiğini bir değişkende tutun. `loop()` her döndüğünde "şu anki zaman − son değişim zamanı" 500 ms'yi geçtiyse LED'i tersine çevirin ve son değişim zamanını güncelleyin. Arada hiç beklemediğiniz için buton kodu da her turda çalışır.
3. Buton kodunu Görev 7'den alın (o da `millis()` kullanıyor, `delay` yok).

**Tamam sayılması için:**
- Kodda hiç `delay` yok.
- Blink hiç aksamıyor ve buton her an tepki veriyor.

### Görev 10 — Kısa ve uzun basışı ayırt edin
**Parçalar:** Uno, buton, kırmızı ve yeşil LED, 2 direnç
**Öğrenilecek:** süre ölçme

**Görev:** Butona 1 saniyeden kısa basılırsa yeşil LED aç/kapa olsun ve Seri Monitör'e "KISA" yazsın. 1 saniyeden uzun basılırsa kırmızı LED aç/kapa olsun ve "UZUN" yazsın.

**Nasıl yapılır:**
1. Butonu debounce ile okuyun (Görev 7).
2. Basıldığı anda `millis()` değerini bir değişkene kaydedin.
3. Bırakıldığı anda süreyi hesaplayın: süre = bırakma anındaki `millis()` − basma zamanı.
4. Süreye göre hangi LED'in değişeceğine karar verin ve süreyi de Seri Monitör'e yazın (`UZUN (1450 ms)` gibi).

**Tamam sayılması için:**
- İki basış türü her seferinde doğru ayırt ediliyor.

---

## BÖLÜM 2 — Analog okuma ve PWM

### Görev 11 — Potansiyometreyi okuyun
**Parçalar:** Uno, potansiyometre
**Öğrenilecek:** `analogRead`, ADC, ondalıklı sayı (`float`)

**Görev:** Potansiyometrenin değerini ve volt karşılığını her 200 ms'de Seri Monitör'e yazın. Çıktı şöyle görünsün: `Ham: 512  Volt: 2.50`

**Bağlantı:**
- Potansiyometrenin bir kenar ucu → 5V
- Diğer kenar ucu → GND
- Orta ucu (sinyal, genellikle `SIG`) → A0

**Nasıl yapılır:**
1. `analogRead(A0)` ile 0–1023 arası değeri okuyun.
2. Volta çevirin: volt = ham × 5,0 / 1023. Bölmede ondalık sonuç almak için sayılardan biri ondalıklı olmalı (5 değil 5.0); değişkeniniz de `float` olmalı.
3. Seri Monitör'e `Ham: 512  Volt: 2.50` biçiminde yazın.
4. Zamanlamayı `millis()` ile yapın (her 200 ms'de bir).
5. Çalışırken potansiyometreyi uçtan uca çevirin.
6. Potansiyometrenin 5V ve GND uçlarını yer değiştirin; ne değiştiğini görün.

**Tamam sayılması için:**
- Potansiyometre uçtan uca çevrildiğinde 0–1023 ve 0,00–5,00 V aralığının tamamı görülüyor.

### Görev 12 — Potansiyometreyle LED parlaklığı
**Parçalar:** Uno, potansiyometre, LED, direnç
**Öğrenilecek:** PWM, `analogWrite`, `map`

**Görev:** Potansiyometreyi çevirdikçe LED'in parlaklığı değişsin.

**Bağlantı:**
- Potansiyometre: Görev 11 ile aynı
- Pin 9 (PWM pini, `~` işaretli) → direnç → LED → GND

**Nasıl yapılır:**
1. Potansiyometreyi okuyun (0–1023).
2. `analogWrite` 0–255 arası değer ister. 0–1023 arası değeri 0–255'e `map` ile dönüştürüp LED pinine verin.
   `map` fonksiyonu bir aralıktaki sayıyı başka bir aralığa orantılı olarak çevirir; parametreleri sırasıyla değer, eski en küçük, eski en büyük, yeni en küçük, yeni en büyük.
3. Çalıştırıp potansiyometreyi çevirin.
4. LED'i PWM olmayan pin 7'ye taşıyıp kodu da güncelleyin. Parlaklığın kademeli değişmediğini, sadece yanıp söndüğünü görün. Sonra pin 9'a geri alın.

**Tamam sayılması için:**
- Parlaklık potansiyometreyle yumuşak bir şekilde değişiyor.
- PWM'in ne olduğunu ve neden yalnızca bazı pinlerde çalıştığını açıklayabiliyorsunuz.

### Görev 13 — LED bar ile seviye göstergesi
**Parçalar:** Uno, potansiyometre, LED bar graph (10), 10 adet 220 Ω direnç
**Öğrenilecek:** `for` döngüsü, pin dizisi

**Görev:** Potansiyometre çevrildikçe LED bar'da yanan LED sayısı 0'dan 10'a çıksın (ses seviyesi göstergesi gibi).

**Yeni kavram — LED bar:** Tek bir kutunun içinde yan yana 10 LED'dir. Her LED'in kendi anotu (`A1`–`A10`) ve katotu (`C1`–`C10`) vardır.

**Bağlantı:**
- Uno pin 2–11 → her biri ayrı dirençle → LED bar `A1`–`A10`
- LED bar `C1`–`C10` → GND
- Potansiyometre → A0 (Görev 11 gibi)

**Nasıl yapılır:**
1. 10 LED'in pin numaralarını (2'den 11'e) bir dizide tutun.
2. `setup()` içinde bir `for` döngüsüyle hepsini `OUTPUT` yapın.
3. Potansiyometre değerini `map` ile 0–10 arası bir seviyeye çevirin.
4. Bir `for` döngüsüyle dizideki LED'leri dolaşın: sırası seviyeden küçük olanları yakın, gerisini söndürün.

**Tamam sayılması için:**
- Yanan LED sayısı potansiyometreyi doğru takip ediyor; uçlarda 0 ve 10 LED görülüyor.

### Görev 14 — RGB LED ile renk geçişi
**Parçalar:** Uno, RGB LED, 3 adet 220 Ω direnç, buton
**Öğrenilecek:** renk karıştırma, birden fazla PWM çıkışı

**Görev:** RGB LED kırmızı → yeşil → mavi → kırmızı şeklinde yumuşak geçişle sürekli renk değiştirsin. Butona basınca geçiş dursun, tekrar basınca devam etsin.

**Yeni kavram — RGB LED:** Tek kılıfta kırmızı (R), yeşil (G) ve mavi (B) üç LED'dir. Üçünün parlaklığını ayrı ayrı ayarlayarak her rengi elde edersiniz (kırmızı + yeşil = sarı, üçü birden = beyaz). Ortak bacağı (`COM`) ortak katot ise GND'ye, ortak anot ise 5V'a bağlanır. Özellik panelinden tipine bakın.

**Bağlantı:**
- Pin 9 → direnç → `R`
- Pin 10 → direnç → `G`
- Pin 11 → direnç → `B`
- `COM` → GND (ortak katot için)
- Buton → pin 2 ve GND

**Nasıl yapılır:**
1. Önce sabit renkler deneyin: kırmızı ve yeşili tam (255), maviyi 0 vererek sarı elde edin. Mor, turkuaz ve beyazı da deneyin.
2. Geçiş için bir "açı" değişkeni (0–767) tutun ve her 10 ms'de bir artırın (`millis()` ile).
   - 0–255 arası: kırmızı azalır, yeşil artar
   - 256–511 arası: yeşil azalır, mavi artar
   - 512–767 arası: mavi azalır, kırmızı artar
   - 767'den sonra 0'a dönün.
3. Buton (debounce'lu) bir `duraklat` değişkenini tersine çevirsin. `duraklat` doğruysa açıyı artırmayın.

**Tamam sayılması için:**
- Renkler takılmadan, yumuşak bir şekilde dönüyor.
- Buton geçişi duraklatıp devam ettiriyor.

### Görev 15 — LDR ile gece lambası
**Parçalar:** Uno, LDR modülü, LED, direnç
**Öğrenilecek:** ışık sensörü, eşik, histerezis

**Görev:** Ortam karanlık olduğunda LED yansın, aydınlık olduğunda sönsün. LED eşik civarında titremesin.

**Yeni kavram — LDR:** Işık şiddetine göre direnci değişen parçadır (ışık arttıkça direnç azalır). Modül bunu analog bir gerilime çevirip `AO` (analog çıkış) pininden verir.

**Bağlantı:**
- LDR modülü `VCC` → 5V, `GND` → GND, `AO` → A0
- Pin 9 → direnç → LED → GND

**Nasıl yapılır:**
1. Önce yalnızca değeri okuyup Seri Monitör'e yazın. Çalışırken LDR'ye tıklayın ve ışık (lux) kaydırıcısını oynatın. Karanlıkta ve aydınlıkta hangi değerlerin okunduğunu not edin. (Değerin ışık arttıkça artıp artmadığına ya da azalıp azalmadığına dikkat edin; eşiği buna göre seçeceksiniz.)
2. Tek eşikle yazın: değer eşiğin bir yanındaysa LED yansın, diğer yanındaysa sönsün.
3. Işık kaydırıcısını eşiğin tam üstüne getirip çok az oynatın. LED'in titrediğini görün.
4. Histerezis ekleyin: iki eşik kullanın. Örneğin LED "karanlık" eşiğini geçince yansın, ama sönmesi için değerin açıkça "aydınlık" eşiğine gelmesi gereksin. Arada kalan bölgede LED önceki durumunu korusun.

**Tamam sayılması için:**
- Karanlıkta LED yanıyor, aydınlıkta sönüyor.
- Işık eşik civarında gezdirilince LED titremiyor.
- Histerezisin neden gerektiğini açıklayabiliyorsunuz.

*İnceleme için hazır örnek: `night-light`*

### Görev 16 — Buzzer ile melodi
**Parçalar:** Uno, buzzer, buton
**Öğrenilecek:** `tone()`, frekans, dizilerle veri tutma

**Görev:** Butona basınca buzzer 8 notalık bir melodi çalsın. Melodi çalarken butona tekrar basılırsa melodi dursun.

**Yeni kavram — buzzer ve frekans:** Buzzer, kendisine verilen titreşim sıklığında ses çıkarır. Frekans (Hz) yükseldikçe ses incelir. Örneğin Do = 262 Hz, Re = 294 Hz, Mi = 330 Hz, Fa = 349 Hz, Sol = 392 Hz, La = 440 Hz, Si = 494 Hz, ince Do = 523 Hz.

**Bağlantı:**
- Buzzer'ın bir ucu → pin 8, diğer ucu → GND
- Buton → pin 2 ve GND

**Nasıl yapılır:**
1. Notaların frekanslarını (Hz) ve sürelerini (ms) iki ayrı diziye yazın. Do-Re-Mi-Fa-Sol-La-Si-Do için frekanslar: 262, 294, 330, 349, 392, 440, 494, 523. Her nota 300 ms, sonuncusu 600 ms olsun.
2. Ses başlatmak için `tone()`, durdurmak için `noTone()` kullanılır; parametrelerini Arduino dokümanından bakın.
3. Melodiyi `delay` ile çalarsanız çalarken butonu okuyamazsınız. Bu yüzden `millis()` ile çalın: "şu an kaçıncı notadayım" ve "bu nota ne zaman başladı" değişkenlerini tutun; notanın süresi dolunca bir sonrakine geçin.
4. Buton (debounce'lu) melodi duruyorsa başlatsın, çalıyorsa durdursun.

**Tamam sayılması için:**
- Melodi butonla başlıyor, sonuna gelince kendiliğinden susuyor.
- Çalarken butona basınca hemen duruyor.

### Görev 17 — NTC ile sıcaklık ölçün
**Parçalar:** Uno, NTC sıcaklık sensörü modülü, kırmızı ve mavi LED, 2 direnç
**Öğrenilecek:** termistör, formülle sensör değeri hesaplama, `log()`

**Görev:** NTC'den okunan değeri °C'ye çevirip her saniye Seri Monitör'e yazın. Sıcaklık 30 °C'nin üstündeyse kırmızı LED, 15 °C'nin altındaysa mavi LED yansın; ikisinin arasında ikisi de sönük kalsın.

**Yeni kavram — NTC (termistör):** Sıcaklık arttıkça direnci azalan bir dirençtir. Modül bunu bir gerilime çevirir; biz gerilimi okuyup formülle sıcaklığı buluruz. **Beta**, termistörün ne kadar hassas olduğunu belirten sabittir (bu modülde 3950).

**Bağlantı:**
- NTC modülü `VCC` → 5V, `GND` → GND, `OUT` → A0
- Pin 9 → direnç → kırmızı LED → GND; pin 10 → direnç → mavi LED → GND

**Nasıl yapılır:**
1. Analog değeri okuyun.
2. Şu formülle sıcaklığa çevirin (formülü ezberlemeniz gerekmez; termistörlerde standarttır):
   - Oran = 1 / (1023 / okunan − 1)
   - Sıcaklık (Kelvin) = 1 / ( ln(Oran) / B + 1 / 298,15 )
   - Sıcaklık (°C) = Sıcaklık (Kelvin) − 273,15
   - B (Beta) = 3950. `ln` doğal logaritmadır; Arduino'da `log()` fonksiyonu doğal logaritma hesaplar.
3. Çalışırken NTC'ye tıklayın ve sıcaklık kaydırıcısını oynatın. Hesapladığınız değerin kaydırıcıdakiyle uyuştuğunu kontrol edin.
4. LED'leri sıcaklığa göre yakın.

**Tamam sayılması için:**
- Hesaplanan sıcaklık kaydırıcıdaki değerle en fazla ±1 °C farklı.
- LED'ler doğru aralıklarda yanıyor.

---

## BÖLÜM 3 — Seri haberleşme ve durum makinesi

### Görev 18 — Seri Monitör'den komutla LED kontrolü
**Parçalar:** Uno, LED, direnç
**Öğrenilecek:** Seri Monitör'den veri okuma, `char` dizisi, metin karşılaştırma

**Görev:** Seri Monitör'den yazılan komutlarla LED'i kontrol edin:

| Komut | Ne olacak |
|---|---|
| `LED ON` | LED yanar, `OK` yazar |
| `LED OFF` | LED söner, `OK` yazar |
| `BLINK 250` | LED 250 ms aralıkla yanıp söner (sayı değiştirilebilir), `OK` yazar |
| `STATUS` | `LED: ACIK`, `LED: KAPALI` ya da `LED: BLINK 250` yazar |
| Başka herhangi bir şey | `ERR` yazar |

**Bağlantı:** Pin 9 → direnç → LED → GND

**Nasıl yapılır:**
1. Seri Monitör'ün satır sonu ayarını **Yeni satır (\n)** yapın. Böylece yazdığınız her komutun sonuna `\n` karakteri eklenir ve komutun bittiğini anlarsınız.
2. Gelen karakterleri 32 elemanlı bir karakter dizisine (tampon) tek tek biriktirin. `\n` gelince dizinin sonunu kapatın, komutu işleyen fonksiyonu çağırın ve tamponu sıfırlayın. Dizi dolmuşsa yeni karakteri eklemeyin.
3. Komutu işleyen fonksiyonda metni karşılaştırın. Şu işleri yapan C fonksiyonlarını araştırıp kullanın:
   - iki metnin tamamen aynı olup olmadığını bulan fonksiyon (`LED ON` için),
   - yalnızca ilk birkaç karakteri karşılaştıran fonksiyon (`BLINK ` ile başlıyor mu?),
   - metni sayıya çeviren fonksiyon (`BLINK 200` içindeki 200 için).
4. Blink'i Görev 9'daki gibi `millis()` ile yapın. LED'in o anki modunu (açık / kapalı / blink) bir değişkende tutun.
5. Dizinin taşmaması için "dizi doldu mu" kontrolünün neden gerektiğini düşünün: 50 karakterlik bir komut gönderip programın çökmediğini görün.

**Tamam sayılması için:**
- Tablodaki beş durum da doğru çalışıyor.
- Çok uzun ya da anlamsız komutlar programı kilitlemiyor.

### Görev 19 — Durum makinesiyle şifreli kapı
**Parçalar:** Uno, yeşil LED, kırmızı LED, 2 direnç, buzzer, buton
**Öğrenilecek:** durum makinesi, `enum`, `switch`

**Görev:** Seri Monitör'den şifre girilen bir kapı kilidi yapın. Kilidin üç durumu olsun:

| Durum | Ne olur | Nereye geçer |
|---|---|---|
| `KILITLI` | Tüm LED'ler sönük | Doğru şifre (`1234`) → `ACIK`; 3. yanlış şifre → `ALARM` |
| `ACIK` | Yeşil LED yanar | 5 saniye sonra kendiliğinden → `KILITLI` |
| `ALARM` | Kırmızı LED yanıp söner, buzzer öter | Butona basılınca → `KILITLI` |

**Bağlantı:**
- Pin 9 → direnç → yeşil LED → GND; pin 10 → direnç → kırmızı LED → GND
- Buzzer → pin 8 ve GND
- Buton → pin 2 ve GND

**Nasıl yapılır:**
1. **Kod yazmadan önce** durum diyagramını kâğıda çizin: her durum bir daire, her geçiş üzerinde ne olduğu yazan bir ok.
2. Üç durumu (`KILITLI`, `ACIK`, `ALARM`) tanımlayın. Bunun için C++'taki `enum` yapısını araştırın. Ayrıca şu anki durumu, durumun başladığı zamanı ve yanlış şifre sayısını tutan değişkenler olsun.
3. Durum değiştirmek için tek bir fonksiyon yazın. Bu fonksiyon yeni durumu atasın, durumun başladığı zamanı kaydetsin ve Seri Monitör'e `DURUM: ACIK` gibi yazsın.
4. `loop()` içinde `switch` ile her durumun işini yapın:
   - `ACIK` durumunda: durum başlayalı 5 saniye geçtiyse `KILITLI` durumuna geçin.
   - `ALARM` durumunda: kırmızı LED'i `millis()` ile yakıp söndürün, butona basılırsa `KILITLI` durumuna geçip yanlış şifre sayısını sıfırlayın.
5. Şifreyi Görev 18'deki satır okuma yöntemiyle alın. Yalnızca `KILITLI` durumundayken şifre kabul edin.

**Tamam sayılması için:**
- Tablodaki bütün geçişler çalışıyor.
- Kâğıttaki durum diyagramı ile kod birebir aynı.

### Görev 20 — Keypad ve LCD ile şifreli kapı
**Parçalar:** Uno, 4x4 membran keypad, I2C LCD 16x2, servo
**Öğrenilecek:** keypad, LCD'ye yazı yazma, servo

**Görev:** Görev 19'daki kilidi bu kez Seri Monitör yerine keypad ve LCD ile yapın. Kapı açılınca servo 90°'ye dönsün, kilitlenince 0°'ye dönsün.
- Şifre girilirken LCD'de her rakam için bir `*` görünsün.
- `#` tuşu "onayla", `*` tuşu "son rakamı sil" olsun.
- LCD'nin ilk satırında durum (`KILITLI`, `ACIK`, `ALARM`), ikinci satırında `Sifre: ****` yazsın.

**Yeni kavramlar:**
- **Keypad:** 4 satır × 4 sütun buton. 16 buton için 16 tel yerine 8 tel kullanılır: Arduino satırları sırayla tarar ve hangi sütunun cevap verdiğine bakar. `Keypad` kütüphanesi bunu sizin yerinize yapar.
- **I2C LCD 16x2:** 16 karakterlik 2 satırı olan ekran. Arkasındaki I2C modülü sayesinde yalnızca 4 tel ile bağlanır (Bölüm 5'te I2C'yi ayrıntılı göreceksiniz).
- **Servo:** Verilen açıya (0–180°) dönüp orada duran motor. `Servo` kütüphanesi onu sürmeyi kolaylaştırır.

**Bağlantı:**
- Keypad `R1`–`R4` → pin 9, 8, 7, 6; `C1`–`C4` → pin 5, 4, 3, 2
- LCD `VCC` → 5V, `GND` → GND, `SDA` → A4, `SCL` → A5
- Servo `V+` → 5V, `GND` → GND, `PWM` (sinyal) → pin 10

**Nasıl yapılır:**
1. Kütüphaneleri ekleyin: `#include <Keypad.h>`, `#include <LiquidCrystal_I2C.h>`, `#include <Servo.h>`
2. Önce her parçayı ayrı ayrı deneyin: basılan tuşu Seri Monitör'e yazın; LCD'ye "Merhaba" yazın; servoyu 0 ile 90 arasında döndürün.
3. Sonra Görev 19'daki durum makinesini bu parçalarla birleştirin.

**Tamam sayılması için:**
- Şifre keypad'den giriliyor, LCD'de doğru bilgi görünüyor, servo kapıyı açıp kapatıyor.

*İnceleme için hazır örnek: `keypad-lock`*

---

## BÖLÜM 4 — Sensörler ve motorlar

### Görev 21 — Potansiyometreyle servo kontrolü
**Parçalar:** Uno, servo, potansiyometre
**Öğrenilecek:** servo kütüphanesi

**Görev:** Potansiyometreyle servonun açısını 0–180° arasında ayarlayın ve açıyı Seri Monitör'e yazın (yalnızca açı değiştiğinde).

**Bağlantı:**
- Servo `V+` → 5V, `GND` → GND, `PWM` → pin 9
- Potansiyometre → A0 (Görev 11 gibi)

**Nasıl yapılır:**
1. `Servo.h` kütüphanesini ekleyin, bir servo nesnesi oluşturun ve `setup()` içinde onu pin 9'a bağlayın (kütüphanenin örneklerine bakın).
2. Potansiyometreyi okuyup `map` ile 0–180'e çevirin ve servoya bu açıya gitmesini söyleyin.
3. Açı değiştiğinde yazmak için önceki açıyı bir değişkende tutun.

**Tamam sayılması için:**
- Servo potansiyometreyi takip ediyor, Seri Monitör yalnızca değişimlerde yazıyor.

### Görev 22 — HC-SR04 ile mesafe ölçün
**Parçalar:** Uno, HC-SR04 ultrasonik mesafe sensörü
**Öğrenilecek:** ses dalgasıyla mesafe ölçme, `pulseIn`, mikrosaniye

**Görev:** HC-SR04 ile mesafeyi cm olarak ölçüp her 100 ms'de Seri Monitör'e yazın.

**Yeni kavram — HC-SR04:** Yarasa gibi çalışır. `TRIG` pinine kısa bir sinyal verince insan kulağının duyamadığı bir ses (ultrason) gönderir. Ses bir engele çarpıp geri dönünce `ECHO` pini, sesin gidip gelme süresi boyunca HIGH kalır. Bu süreyi ölçüp ses hızıyla çarparak mesafeyi buluruz. Mikrosaniye (µs) milisaniyenin binde biridir.

**Bağlantı:**
- `VCC` → 5V, `GND` → GND, `TRIG` → pin 9, `ECHO` → pin 10

**Nasıl yapılır:**
1. Ölçüm şöyle yapılır: TRIG pinini kısa bir süre LOW yapın, sonra **10 mikrosaniye** HIGH yapıp tekrar LOW yapın (tetik sinyali). Ardından ECHO pininin ne kadar süre HIGH kaldığını mikrosaniye cinsinden ölçün. Bu iş için `delayMicroseconds()` ve `pulseIn()` fonksiyonlarını araştırın; `pulseIn`'e en fazla 30 ms bekleyecek bir zaman aşımı verin.
2. Mesafeyi hesaplayın. Ses 1 µs'de 0,0343 cm yol alır; ses gidip geldiği için ikiye böleriz:
   - Mesafe (cm) = süre (µs) × 0,0343 / 2
3. Süre 0 gelirse (zaman aşımı, yani engel yok ya da çok uzak) `MENZIL DISI` yazın.
4. Çalışırken sensöre tıklayın, mesafe kaydırıcısını oynatın ve ölçümle karşılaştırın.

**Tamam sayılması için:**
- Ölçülen mesafe kaydırıcıdaki değerle en fazla ±%1 farklı (örneğin 400 cm'de `pulseIn` ile ~397–398 cm ölçülmesi normaldir).

### Görev 23 — Park sensörü
**Parçalar:** Uno, HC-SR04, buzzer, yeşil + sarı + kırmızı LED, 3 direnç
**Öğrenilecek:** sensör + çıkışları birleştirme, mesafeye göre değişen zamanlama

**Görev:** Arabalardaki park sensörünü yapın:

| Mesafe | LED | Buzzer |
|---|---|---|
| 50 cm üstü | Yeşil | Sessiz |
| 20–50 cm | Sarı | Yavaş bip (her 600 ms'de bir) |
| 10–20 cm | Kırmızı | Hızlı bip (her 200 ms'de bir) |
| 10 cm altı | Kırmızı yanıp söner | Sürekli ses |

**Bağlantı:**
- HC-SR04: Görev 22 ile aynı
- Pin 3, 4, 5 → dirençlerle → yeşil, sarı, kırmızı LED → GND
- Buzzer → pin 8 ve GND

**Nasıl yapılır:**
1. Mesafeyi Görev 22'deki gibi ölçün; ölçümü 60 ms'de bir yapın.
2. Mesafeye göre bip aralığını belirleyin. Bip'i `delay` ile değil `millis()` ile yapın: "son bip zamanı" tutun, aralık dolunca 1000 Hz'lik 50 ms'lik kısa bir ses çalın (`tone()` süre parametresi de alabilir).
3. LED'leri tabloya göre yakın.

**Tamam sayılması için:**
- Mesafe kaydırıcısı değiştikçe ses ve LED'ler tabloya göre değişiyor.

*İnceleme için hazır örnek: `parking-sensor`*

### Görev 24 — PIR ile hareket alarmı
**Parçalar:** Uno, PIR hareket sensörü, buzzer, kırmızı LED, direnç, buton
**Öğrenilecek:** hareket sensörü, alarmı kurma/kapatma

**Görev:** Butonla alarm kurulup kapatılsın. Alarm kuruluyken hareket algılanırsa kırmızı LED yansın ve buzzer 3 kez ötsün. Alarm kapalıyken hareket görmezden gelinsin. Her algılamayı, kartın açılışından kaçıncı saniyede olduğuyla Seri Monitör'e yazın (`HAREKET: 42. saniye`).

**Yeni kavram — PIR:** İnsan ve hayvan vücudunun yaydığı ısı (kızılötesi) değişimini algılayan hareket sensörüdür. Hareket görünce `OUT` pini bir süre HIGH olur.

**Bağlantı:**
- PIR `VCC` → 5V, `GND` → GND, `OUT` → pin 7
- Pin 9 → direnç → kırmızı LED → GND
- Buzzer → pin 8 ve GND; buton → pin 2 ve GND

**Nasıl yapılır:**
1. Önce PIR'in `OUT` değerini Seri Monitör'e yazın. Çalışırken PIR'e tıklayıp hareket tetikleyin ve pinin ne kadar süre HIGH kaldığını görün.
2. Hareketi "LOW'dan HIGH'a geçtiği an" olarak algılayın (Görev 6'daki durum değişimi mantığı); yoksa PIR HIGH kaldığı sürece alarm tekrar tekrar tetiklenir.
3. Alarm kurulu mu bilgisini bir `bool` değişkende tutun; buton bunu tersine çevirsin ve Seri Monitör'e `ALARM KURULDU` / `ALARM KAPATILDI` yazsın.
4. 3 bip'i `millis()` ile yapın.

**Tamam sayılması için:**
- Alarm kuruluyken her harekette tam bir kez 3 bip çalıyor; kapalıyken hiçbir şey olmuyor.

### Görev 25 — DHT22 ve röle ile termostat
**Parçalar:** Uno, DHT22, röle modülü, potansiyometre, I2C LCD 16x2
**Öğrenilecek:** sıcaklık-nem sensörü, röle, histerezisle kontrol

**Görev:** Potansiyometreyle 18–30 °C arasında bir hedef sıcaklık seçin. Ortam sıcaklığı hedefin altındaysa röle (ısıtıcıyı temsil eder) açılsın, hedefe ulaşınca kapansın. LCD'de şunlar görünsün:
```
Olc:22.5C Nem:40
Hedef:24C ISIT
```
(Röle kapalıyken ikinci satırın sonunda `BEKLE` yazsın.)

**Yeni kavramlar:**
- **DHT22:** Sıcaklık ve nemi ölçen, tek veri teliyle bağlanan sensör. Yavaştır: 2 saniyeden sık okunmamalıdır. `DHT` kütüphanesiyle kullanılır.
- **Röle modülü:** `IN` pinine sinyal gelince içindeki anahtarı kapatır. Gerçek hayatta 220 V'luk bir ısıtıcıyı Arduino'nun 5 V'luk sinyaliyle açıp kapatmayı sağlar. Bazı röle modülleri HIGH ile, bazıları LOW ile çeker; özellik panelinden bakın.

**Bağlantı:**
- DHT22 `VCC` → 5V, `GND` → GND, veri pini (`SDA` yazan pin) → pin 7
- Röle modülü `VCC` → 5V, `GND` → GND, `IN` → pin 8
- Potansiyometre → A0
- LCD → A4 (SDA), A5 (SCL), 5V, GND

**Nasıl yapılır:**
1. `DHT.h` kütüphanesini ekleyin; sensörü pin 7 ve DHT22 tipiyle tanımlayıp `setup()` içinde başlatın.
2. Her 2 saniyede bir sıcaklığı ve nemi okuyun (kütüphanede bunları okuyan fonksiyonları bulun). Değer okunamazsa kütüphane "sayı değil" (NaN) döndürür; bunu kontrol edip LCD'de `SENSOR HATASI` yazın.
3. Hedefi potansiyometreden `map` ile 18–30 arasına çevirerek bulun.
4. ±0,5 °C histerezis uygulayın: sıcaklık `hedef − 0,5`'in altına düşünce röleyi açın, `hedef + 0,5`'in üstüne çıkınca kapatın, arada durumu değiştirmeyin.
5. Çalışırken DHT22'ye tıklayıp sıcaklık kaydırıcısıyla deneyin.

**Tamam sayılması için:**
- Röle doğru anlarda açılıp kapanıyor ve hedef civarında titremiyor.
- LCD bilgileri doğru ve güncel.

*İnceleme için hazır örnek: `thermostat`*

### Görev 26 — Toprak nemine göre otomatik sulama
**Parçalar:** Uno, toprak nem sensörü, röle modülü, mavi LED, direnç
**Öğrenilecek:** zamanlı çalışma döngüsü, bekleme süresi

**Görev:** Toprak nemi %30'un altına düşünce röle (pompayı temsil eder) 5 saniye çalışsın, sonra suyun toprağa yayılması için 30 saniye beklensin. Bekleme bitmeden pompa tekrar çalışmasın. Pompa çalışırken mavi LED yansın. Nem değerini ve sistemin durumunu (`BEKLIYOR`, `SULUYOR`, `DINLENIYOR`) her saniye Seri Monitör'e yazın.

**Bağlantı:**
- Toprak nem sensörü `VCC` → 5V, `GND` → GND, `AO` → A0
- Röle modülü `VCC` → 5V, `GND` → GND, `IN` → pin 8; mavi LED → pin 9 (dirençle)

**Nasıl yapılır:**
1. Önce sensör değerini okuyun ve nem kaydırıcısını oynatarak kuru ve ıslak toprakta hangi değerlerin geldiğini not edin.
2. Değeri yüzdeye çevirin (`map` ile; kuru toprak %0, çok ıslak toprak %100 olacak şekilde).
3. Üç durumlu bir durum makinesi yazın (Görev 19'daki gibi): `BEKLIYOR` → (nem < %30) → `SULUYOR` → (5 s) → `DINLENIYOR` → (30 s) → `BEKLIYOR`.

**Tamam sayılması için:**
- Nem kaydırıcısı düşürülünce sulama döngüsü doğru sırayla ve doğru sürelerle çalışıyor.

### Görev 27 — L298N ile DC motor kontrolü
**Parçalar:** Uno, L298N motor sürücü, DC motor, pil, potansiyometre, buton
**Öğrenilecek:** motor sürücü, H köprüsü, ayrı güç kaynağı

**Görev:** Motorun hızı potansiyometreyle ayarlansın, butona her basışta dönüş yönü değişsin. Yön değiştirirken motor önce dursun, 300 ms beklensin, sonra ters yöne dönsün. Hızı (%) ve yönü (`ILERI` / `GERI`) Seri Monitör'e yazın.

**Yeni kavramlar:**
- **Motor sürücü:** Arduino'nun pini motoru doğrudan döndürecek kadar akım veremez. Motor sürücü, Arduino'dan gelen küçük sinyale göre motora pilden büyük akım verir.
- **H köprüsü:** Motorun iki ucuna verilen gerilimin yönünü değiştirerek motoru ileri ya da geri döndüren devre. L298N'de iki tane vardır.
- **L298N pinleri:** `IN1`/`IN2` yönü belirler (biri HIGH diğeri LOW → bir yön; tersi → diğer yön; ikisi de LOW → dur). `ENA` hızı belirler (PWM). `OUT1`/`OUT2` motora gider. `12V` pilin artısına bağlanır.

**Bağlantı:**
- Pil `+` → L298N `12V`; pil `−` → L298N `GND`
- L298N `GND` → Uno GND (**ortak GND şart**)
- L298N `OUT1` ve `OUT2` → motorun iki ucu
- L298N `IN1` → pin 7, `IN2` → pin 8, `ENA` → pin 9 (PWM)
- Potansiyometre → A0; buton → pin 2 ve GND
- L298N'ye tıklayıp ENA jumper'ının (köprüsünün) **takılı olmadığından** emin olun; takılıysa motor hep tam hızda döner.

**Nasıl yapılır:**
1. Önce sabit hızla bir yöne döndürün: IN1'i HIGH, IN2'yi LOW yapın ve ENA'ya 200 PWM değeri verin.
2. Hızı potansiyometreden alın (`map` ile 0–255).
3. Yön değiştirmeyi bir durum makinesiyle yapın: `DONUYOR` → (butona basıldı) → `DURUYOR` (her iki IN de LOW, 300 ms) → yön değişkenini çevir → `DONUYOR`.

**Tamam sayılması için:**
- Hız ve yön doğru, yön değişimi önce durup sonra oluyor.
- Ortak GND'nin neden gerektiğini açıklayabiliyorsunuz.

### Görev 28 — Step motorla ibre
**Parçalar:** Uno, 28BYJ-48 step motor (ULN2003 sürücülü), potansiyometre
**Öğrenilecek:** step motor, adım sayma

**Görev:** Step motor, potansiyometrenin konumunu takip eden bir ibre gibi dönsün: potansiyometre en solda iken 0°, en sağda iken 180°.

**Yeni kavram — step motor:** Sürekli dönmek yerine küçük, eşit adımlarla dönen motordur. Kaç adım attırdığınızı sayarak konumunu bilirsiniz. 28BYJ-48 bir tam turu yaklaşık 2048 adımda atar.

**Bağlantı:**
- Sürücü `IN1`–`IN4` → pin 8, 9, 10, 11
- Sürücünün besleme ve GND uçları → 5V ve GND
- Potansiyometre → A0

**Nasıl yapılır:**
1. `Stepper.h` kütüphanesini kullanın. Motoru tur başına 2048 adım ve pin 8, 10, 9, 11 sırasıyla tanımlayın (pin sırasına dikkat: 28BYJ-48 için 1-3-2-4 sırası kullanılır). Hızı 10 tur/dakika yapın.
2. Hedef konumu adım cinsinden hesaplayın: 180° = 1024 adım, yani potansiyometreyi `map` ile 0–1024'e çevirin.
3. Şu anki konumu bir değişkende tutun. `loop()`'un her turunda hedefe doğru **yalnızca 1 adım** atın (ileri ya da geri) ve konumu güncelleyin. Böylece motor dönerken de potansiyometre okunmaya devam eder.

**Tamam sayılması için:**
- İbre potansiyometreyi takip ediyor; potansiyometre birkaç kez ileri geri çevrildikten sonra en sola alınınca ibre yine 0°'ye dönüyor (adım kaçırmıyor).

*İnceleme için hazır örnek: `stepper-dial`*

### Görev 29 — MPU6050 ile eğim ölçer
**Parçalar:** Uno, MPU6050, I2C LCD 16x2
**Öğrenilecek:** ivmeölçer, trigonometriyle açı hesaplama

**Görev:** MPU6050'nin ivme değerlerinden öne-arkaya eğimi (pitch) ve sağa-sola eğimi (roll) derece olarak hesaplayıp LCD'de gösterin. Eğimlerden biri 30°'yi geçerse LCD'nin ikinci satırında `EGIM UYARISI` yazsın.

**Yeni kavramlar:**
- **IMU / MPU6050:** İçinde ivmeölçer ve jiroskop olan sensör. Dronlarda ve telefonlarda kullanılır.
- **İvmeölçer:** Üç eksendeki (X, Y, Z) ivmeyi ölçer. Sensör dururken ölçtüğü tek ivme yer çekimidir (1 g). Sensör eğildikçe yer çekimi eksenlere farklı oranlarda dağılır; bu oranlardan eğim açısı hesaplanır.
- **Pitch / roll:** Uçak ve dronlarda kullanılan açı adları. Pitch burnun yukarı-aşağı, roll kanatların sağa-sola eğimidir.
- **`atan2(y, x)`:** Bir dik üçgenin iki kenarından açıyı (radyan olarak) bulan fonksiyon. Radyanı dereceye çevirmek için 180/π ile çarparız.

**Bağlantı:**
- MPU6050 `VCC` → 5V, `GND` → GND, `SDA` → A4, `SCL` → A5
- LCD de aynı A4 ve A5'e bağlanır (I2C'de birden çok cihaz aynı iki teli paylaşabilir)

**Nasıl yapılır:**
1. `Adafruit_MPU6050.h` kütüphanesini kullanın ve üç eksendeki ivmeyi (ax, ay, az) okuyun.
2. Açıları hesaplayın:
   - pitch = atan2(ax, √(ay² + az²)) × 180 / π
   - roll = atan2(ay, az) × 180 / π
3. LCD'yi her 200 ms'de bir güncelleyin.
4. Çalışırken MPU6050'ye tıklayıp ivme kaydırıcılarını oynatın.

**Tamam sayılması için:**
- Sensör düzken açılar 0'a yakın; kaydırıcılarla eğildikçe açılar mantıklı yönde değişiyor.
- 30° sınırında uyarı çıkıyor.

*İnceleme için hazır örnek: `imu-tilt`*

---

## BÖLÜM 5 — Haberleşme protokolleri (I2C, SPI, 1-Wire, UART)

Bu bölümün amacı yeni bir modülü **kendi başınıza** kullanabilmek: parçanın açıklamasını okuyup hangi protokolü kullandığını, nasıl bağlanacağını ve hangi kütüphaneyle konuşulacağını bulmak.

### Görev 30 — I2C tarayıcı
**Parçalar:** Uno, I2C LCD 16x2, BME280, DS3231
**Öğrenilecek:** I2C adresleri, `Wire` kütüphanesi

**Görev:** I2C hattına bağlı bütün cihazların adreslerini bulup Seri Monitör'e yazan bir program yazın. Çıktı şöyle görünsün:
```
Bulundu: 0x27
Bulundu: 0x68
Bulundu: 0x76
Toplam: 3 cihaz
```

**Bağlantı:** LCD ve DS3231 için `VCC` → 5V; BME280 için `VCC` → **3.3V** (5V'a bağlanırsa uygulama "yanar" hatası verir). Üç cihazın da `GND` → GND, `SDA` → A4, `SCL` → A5. (Yani üç cihazın SDA'ları aynı noktaya, SCL'leri aynı noktaya bağlanır.)

**Nasıl yapılır:**
1. `Wire.h` kütüphanesini ekleyin ve `setup()` içinde I2C hattını başlatın.
2. 1'den 127'ye kadar bütün adresleri deneyin: her adrese boş bir iletim başlatıp bitirin. İletimi bitiren fonksiyon 0 döndürürse o adreste bir cihaz cevap vermiştir. (`Wire` kütüphanesinde iletimi başlatan ve bitiren fonksiyonları bulun.)
3. Adresi onaltılık (hex) yazdırın (`Serial.print` ikinci parametre olarak sayı tabanı alabilir). 16'dan küçük adreslerin başına `0` ekleyin.
4. Taramayı yalnızca bir kez, `setup()` içinde yapın.
5. SDA ile SCL'yi ters bağlayıp tekrar deneyin. Sonra düzeltin.
6. Bir cihazın telini söküp taramanın sonucunun değiştiğini görün.

**Tamam sayılması için:**
- Üç cihazın adresi de bulunuyor. Hangi adresin hangi cihaza ait olduğunu söyleyebiliyorsunuz.
- Bu tarayıcıyı bundan sonraki görevlerde I2C cihazı bulunamadığında ilk kontrol aracı olarak kullanıyorsunuz.

### Görev 31 — I2C LCD'ye yazı
**Parçalar:** Uno, I2C LCD 16x2, buton
**Öğrenilecek:** LCD imleci, ekranı titretmeden güncelleme

**Görev:** LCD'nin ilk satırında takımınızın adı, ikinci satırında `Sure: 125 s` şeklinde kartın açılışından beri geçen saniye yazsın. Butona basınca süre sıfırlansın.

**Bağlantı:** LCD → A4, A5, 5V, GND; buton → pin 2 ve GND

**Nasıl yapılır:**
1. `LiquidCrystal_I2C.h` kütüphanesini ekleyin ve LCD'yi adres 0x27, 16 sütun, 2 satır ile tanımlayın. `setup()` içinde LCD'yi başlatın, arka ışığını açın, imleci sol üst köşeye (sütun 0, satır 0) götürüp takım adını yazın.
2. İkinci satırı saniyede bir güncelleyin. **Her seferinde ekranı tamamen silmeyin**: ekranın tamamı silinip yeniden yazıldığı için ekran titrer. Bunun yerine imleci yalnızca sayının yazıldığı yere (sütun 6, satır 1) götürüp yeni sayıyı yazın.
3. Sayı 100'den 5'e düştüğünde (sıfırlama sonrası) eski rakamların ekranda kaldığını görün (`5 0 s` gibi). Sayının arkasına birkaç boşluk yazarak bunu çözün.

**Tamam sayılması için:**
- Ekran titremeden güncelleniyor, sıfırlamadan sonra eski rakam kalmıyor.

*İnceleme için hazır örnek: `lcd-i2c`*

### Görev 32 — OLED ekranda canlı grafik
**Parçalar:** Uno, SSD1306 OLED (128x64), potansiyometre
**Öğrenilecek:** piksel tabanlı ekran, ekran tamponu, kayan grafik

**Görev:** OLED'de potansiyometre değerini kayan bir çizgi grafik olarak gösterin: her yeni değer sağ taraftan girsin, eski değerler sola kaysın. Ekranın sol üst köşesinde anlık değer sayı olarak yazsın.

**Yeni kavram — OLED ve ekran tamponu:** OLED, her pikseli ayrı ayrı kontrol edilen bir ekrandır (128 × 64 piksel). Kütüphane önce Arduino'nun belleğindeki bir "tampon"a çizer; siz "ekrana gönder" komutunu verdiğinizde tamponun tamamı ekrana aktarılır.

**Bağlantı:** OLED `VIN` → 5V, `GND` → GND, `DATA` → A4, `CLK` → A5 (`DATA` = SDA, `CLK` = SCL); potansiyometre → A0

**Nasıl yapılır:**
1. `Adafruit_SSD1306.h` kütüphanesini kullanın. Ekranı 128 × 64 piksel olarak tanımlayıp `setup()` içinde 0x3C adresiyle başlatın (kütüphanenin örneklerine bakın).
2. Son 128 değeri bir dizide tutun (her biri 0–63 arası, yani ekran yüksekliğine `map` edilmiş).
3. Her 50 ms'de bir: diziyi bir sola kaydırın, en sona yeni değeri koyun.
4. Çizim sırası: tamponu temizleyin → her x için bir önceki noktadan bu noktaya çizgi çizin → sol üst köşeye ham değeri yazın → tamponu ekrana gönderin.
5. Y ekseninin ters olduğuna dikkat edin: ekranda y = 0 en üsttür. Büyük değerin yukarıda görünmesi için `63 − değer` kullanın.

**Tamam sayılması için:**
- Grafik akıcı bir şekilde kayıyor ve potansiyometreyi doğru takip ediyor.

*İnceleme için hazır örnek: `oled-ssd1306`*

### Görev 33 — Hava istasyonu
**Parçalar:** Uno, BME280, DS3231 saat modülü, SSD1306 OLED
**Öğrenilecek:** aynı hatta birden çok I2C cihazı, gerçek zaman saati, basınçtan irtifa

**Görev:** OLED'de saniyede bir güncellenen şu bilgiler görünsün:
```
14:32:05
Sicaklik: 23.4 C
Nem:      45 %
Basinc: 1013.2 hPa
Irtifa:   0 m
```

**Yeni kavramlar:**
- **BME280:** Sıcaklık, nem ve hava basıncını ölçen sensör.
- **DS3231 (RTC, gerçek zaman saati):** Kendi pili sayesinde Arduino kapalıyken bile saati ve tarihi tutan modül.
- **Hava basıncı ve irtifa:** Yükseğe çıktıkça hava basıncı azalır. Deniz seviyesindeki basınç yaklaşık 1013,25 hPa'dır. Ölçtüğümüz basıncı bununla karşılaştırarak yaklaşık yüksekliği buluruz. Dronlar irtifayı bu şekilde de tahmin eder.

**Bağlantı:**
- DS3231 `VCC` → 5V, `GND` → GND, `SDA` → A4, `SCL` → A5
- BME280 `VCC` → **3.3V** (5V'a bağlanırsa uygulama "yanar" hatası verir), `GND` → GND, `SDA` → A4, `SCL` → A5
- SSD1306 OLED `VIN` → 5V, `GND` → GND, `DATA` → A4, `CLK` → A5 (`DATA` = SDA, `CLK` = SCL)

**Nasıl yapılır:**
1. Önce Görev 30'daki tarayıcıyla üç adresi görün.
2. Kütüphaneler: `Adafruit_BME280.h` (sensör 0x76 adresinde), `RTClib.h` (DS3231 için; o anki saati veren fonksiyonu bulun), `Adafruit_SSD1306.h`.
3. İrtifayı hesaplayın:
   - İrtifa (m) = 44330 × (1 − (basınç / 1013,25) ^ 0,1903)
   - Basınç hPa cinsindendir; `^` üs almadır (Arduino'da `pow()` fonksiyonu).
4. Saati yazarken tek haneli sayıların başına `0` ekleyin (`14:05:09`, `14:5:9` değil).
5. Çalışırken BME280'e tıklayıp basıncı düşürün ve irtifanın arttığını görün.

**Tamam sayılması için:**
- Beş bilgi de ekranda ve saniyede bir güncelleniyor.
- Basınç düştükçe irtifa artıyor.

*İnceleme için hazır örnek: `weather-station`*

### Görev 34 — Tartı
**Parçalar:** Uno, HX711 (yük hücresiyle), I2C LCD 16x2, buton
**Öğrenilecek:** yük hücresi, dara alma, ortalama ile gürültü azaltma

**Görev:** Ağırlığı gram olarak LCD'de gösterin. Butona basınca dara alınsın: o anki ağırlık sıfır kabul edilsin (mutfak tartısında kabı koyup sıfırlamak gibi).

**Yeni kavramlar:**
- **Yük hücresi:** Üzerine ağırlık binince çok az esneyen ve bu esnemeyi çok küçük bir gerilim değişimine çeviren metal parça.
- **HX711:** Yük hücresinin çok küçük gerilimini büyütüp sayıya çeviren modül. `DT` (veri) ve `SCK` (saat) pinleriyle bağlanır.
- **Dara:** Kabın ağırlığı. Dara almak, ölçümden kabın ağırlığını çıkarmaktır.
- **Gürültü:** Ölçümlerdeki küçük, rastgele oynamalar. Birkaç ölçümün ortalaması alınarak azaltılır.

**Bağlantı:** HX711 `VCC` → 5V, `GND` → GND, `DT` → pin 3, `SCK` → pin 4; LCD → I2C; buton → pin 2 ve GND

**Nasıl yapılır:**
1. `HX711.h` kütüphanesini ekleyin ve modülü DT = pin 3, SCK = pin 4 ile başlatın.
2. HX711'e tıklayıp özellik panelindeki **Kalibrasyon faktörü (sayım/g)** alanına bakın. Bu değeri kütüphaneye ölçek katsayısı olarak verin.
3. Kütüphanede dara alan (sıfırlayan) fonksiyonu ve birkaç ölçümün ortalamasını gram olarak veren fonksiyonu bulun. Ölçümde 10 okumanın ortalamasını kullanın.
4. Çalışırken ağırlık kaydırıcısıyla deneyin.

**Tamam sayılması için:**
- Gösterilen ağırlık kaydırıcıdaki değerle uyuşuyor.
- Dara butonuna basınca ekran 0 g gösteriyor, sonraki ölçümler buna göre yapılıyor.

### Görev 35 — SPI ile LED matris
**Parçalar:** Uno, MAX7219 8x8 LED matris, potansiyometre
**Öğrenilecek:** SPI bağlantısı, bitlerle desen çizme

**Görev:** 8x8 matriste bir ok (→) işareti çizin ve potansiyometreyle oku sağa sola kaydırın.

**Yeni kavram — MAX7219:** 64 LED'i (8 satır × 8 sütun) 3 telle sürmeyi sağlayan çip. SPI ile konuşur. Yalnızca veri alıp göstermesi gerektiği için MISO (cihazdan Arduino'ya) hattı kullanılmaz.

**Bağlantı:**
- `VCC` → 5V, `GND` → GND
- `DIN` (veri girişi = MOSI) → pin 11
- `CLK` (saat = SCK) → pin 13
- `CS` (cihaz seçme) → pin 10

**Nasıl yapılır:**
1. `LedControl.h` kütüphanesini kullanın; matrisi DIN = 11, CLK = 13, CS = 10 ve 1 matris olarak tanımlayın.
2. `setup()` içinde matrisi uyku modundan çıkarın, parlaklığı orta (8) yapın ve ekranı temizleyin.
3. Oku önce 8×8 kareli bir kâğıda çizin. Her satırı 8 bitlik bir sayıya çevirin (yanan kare 1, sönük kare 0) ve bu 8 sayıyı bir bayt dizisinde tutun.
4. Kaydırma miktarını potansiyometreden alın (0–7) ve her satırı `>>` (sağa bit kaydırma) ile kaydırıp matrise satır satır yazın.
5. I2C ile SPI'yi karşılaştıran 3 madde yazın: tel sayısı, cihazların nasıl seçildiği (adres mi, CS teli mi), hız.

**Tamam sayılması için:**
- Ok matriste düzgün görünüyor ve potansiyometreyle kayıyor.
- I2C–SPI karşılaştırması yazılmış.

### Görev 36 — 1-Wire ile iki sıcaklık sensörü
**Parçalar:** Uno, 2 adet DS18B20, 4,7 kΩ direnç
**Öğrenilecek:** 1-Wire protokolü, cihaz adresleri

**Görev:** Aynı tek veri teline bağlı iki DS18B20'nin adreslerini ve sıcaklıklarını ayrı ayrı Seri Monitör'e yazın:
```
Sensor 0 [28FF4A1B...]: 23.50 C
Sensor 1 [28FF9C02...]: 31.25 C
```

**Yeni kavram — DS18B20:** Dijital sıcaklık sensörü. 1-Wire protokolüyle konuşur; aynı tek tele çok sayıda sensör bağlanabilir ve her biri fabrikada verilmiş benzersiz adresiyle ayırt edilir.

**Bağlantı:**
- İki sensörün de `VCC` → 5V, `GND` → GND
- İki sensörün de `DQ` (veri) → pin 4
- 4,7 kΩ direnç pin 4 ile 5V arasına (pull-up; 1-Wire hattının boştayken HIGH durması için gerekir)

**Nasıl yapılır:**
1. `OneWire.h` ve `DallasTemperature.h` kütüphanelerini ekleyin; 1-Wire hattını pin 4'te tanımlayıp sensör nesnesini bu hatta bağlayın ve `setup()` içinde başlatın.
2. Kütüphaneyi kullanarak hatta kaç sensör bulunduğunu yazın.
3. Her sensörün adresini alın ve 8 baytı hex olarak yazın.
4. Her 2 saniyede bir tüm sensörlerden ölçüm isteyin, sonra her sensörün sıcaklığını adresiyle okuyun.
6. Sensörlere tıklayıp sıcaklıklarını farklı değerlere ayarlayın; doğru sensörün doğru değeri verdiğini kontrol edin.

**Tamam sayılması için:**
- İki sensör de bulunuyor; her birinin sıcaklığı kendi kaydırıcısını takip ediyor.

*İnceleme için hazır örnek: `ds18b20-multi`*

### Görev 37 — RFID kartla kapı
**Parçalar:** Uno, MFRC522 RFID okuyucu, RFID kart, servo, yeşil ve kırmızı LED, 2 direnç
**Öğrenilecek:** RFID, kart kimliği (UID), SPI ile modül

**Görev:** Yetkili bir kart okutulunca servo kapıyı 3 saniye açsın ve yeşil LED yansın. Yetkisiz kartta kırmızı LED 1 saniye yansın ve kapı açılmasın. Okunan her kartın UID'sini Seri Monitör'e `KART: DE AD BE EF -> YETKILI` şeklinde yazın.

**Yeni kavramlar:**
- **RFID:** Kartı okuyucuya yaklaştırınca, kartın içindeki küçük çipin radyo dalgasıyla okunması (toplu taşıma kartı, otel kapısı).
- **UID:** Her kartın benzersiz kimlik numarası.

**Bağlantı (SPI):**
- MFRC522 `3.3V` → 3.3V (**5V değil**), `GND` → GND
- `SDA` (bu modülde cihaz seçme = CS) → pin 10
- `SCK` → 13, `MOSI` → 11, `MISO` → 12, `RST` → pin 9
- Servo `PWM` → pin 6; LED'ler → pin 4 ve 5 (dirençle)
- **Not (3,3 V mantık düzeyi):** MFRC522'nin sinyal girişleri 3,3 V mantıklıdır; 5 V Uno pinlerine doğrudan bağlanınca simülatörde sarı `logic-voltage` uyarısı çıkar. Gerçek donanımda Arduino'dan modüle giden hatlarda gerilim bölücü (örneğin 1 kΩ + 2 kΩ) gerekir.

**Nasıl yapılır:**
1. `SPI.h` ve `MFRC522.h` kütüphanelerini ekleyin; okuyucuyu SS = pin 10, RST = pin 9 ile tanımlayın. `setup()` içinde önce SPI'yi, sonra okuyucuyu başlatın.
2. `loop()` içinde "yeni kart var mı" ve "kartın numarası okundu mu" kontrollerinin ikisi de doğruysa kart okunmuştur. Kartın UID baytlarını ve UID uzunluğunu kütüphanenin `uid` alanında bulun.
3. Önce yalnızca UID'yi yazdırın. Kartı okuyucuya yaklaştırmak için karta tıklayın.
4. Yetkili UID'leri kodda bir dizide tutun ve okunan UID ile bayt bayt karşılaştırın.
5. Kartın özellik panelinden UID'sini değiştirip yetkisiz kartı deneyin.

**Tamam sayılması için:**
- Yetkili ve yetkisiz kart doğru ayırt ediliyor; kapı 3 saniye sonra kendiliğinden kapanıyor.

*İnceleme için hazır örnek: `rfid-door`*

### Görev 38 — GPS verisini kütüphanesiz çözün
**Parçalar:** Uno, NEO-6M GPS modülü
**Öğrenilecek:** NMEA formatı, metni parçalara ayırma, koordinat dönüşümü

**Görev:** GPS'ten gelen `$GPGGA` satırını kütüphane kullanmadan kendiniz parçalayıp enlem, boylam ve uydu sayısını yazın:
```
Enlem: 41.015137  Boylam: 28.979530  Uydu: 8
```
Sonra aynı işi `TinyGPSPlus` kütüphanesiyle yapıp iki sonucu karşılaştırın.

**Yeni kavramlar:**
- **GPS:** Uydulardan gelen sinyallerle konumu bulan sistem. Modül konumu saniyede bir, metin satırları olarak seri porttan gönderir.
- **NMEA cümlesi:** GPS modülünün gönderdiği, virgülle ayrılmış satır. Örneğin:
  ```
  $GPGGA,123519,4807.038,N,01131.000,E,1,08,0.9,545.4,M,46.9,M,,*47
  ```
  Alanlar sırayla: saat (12:35:19), enlem (4807.038), N/S, boylam (01131.000), E/W, konum kalitesi (1 = konum var), uydu sayısı (08), …
- **Derece-dakika formatı:** `4807.038` = 48 derece 07,038 dakika. Ondalık dereceye çevirmek için: 48 + 7,038 / 60 = 48,1173. Güney (S) ve batı (W) için sonuç eksi yapılır.
- **Fix:** GPS'in konumunu bulmuş olması. Fix yokken konum alanları boş gelir.

**Bağlantı:**
- GPS `VCC` → 5V, `GND` → GND
- GPS `TX` → Uno pin 4 (Arduino'nun dinlediği pin), GPS `RX` → Uno pin 3
- **Not (3,3 V mantık düzeyi):** NEO-6M'in `RX` girişi 3,3 V mantıklıdır; 5 V Uno pinine doğrudan bağlanınca simülatörde sarı `logic-voltage` uyarısı çıkar. Gerçek donanımda Uno TX → GPS RX arasına gerilim bölücü (örneğin 1 kΩ + 2 kΩ) gerekir.

**Nasıl yapılır:**
1. `SoftwareSerial.h` ile pin 4 (RX) ve pin 3 (TX) üzerinde 9600 hızında bir seri port açın.
2. Önce gelen her karakteri olduğu gibi Seri Monitör'e aktarın ve satırları görün.
3. Görev 18'deki gibi satırları bir tampona biriktirin (tampon 100 karakter olsun).
4. Satır `$GPGGA` ile başlıyorsa virgüllere göre alanlara ayırın. Virgülleri sayarak ilerleyin; boş alanlara (`,,`) dikkat edin.
5. Enlem ve boylamı ondalık dereceye çevirin.
6. Sonra `TinyGPSPlus` (başlık dosyası `TinyGPS++.h`) kütüphanesiyle kütüphaneli sürümü yazın: gelen her karakteri kütüphaneye verin; enlem ve boylamı kütüphanenin konum alanından okuyun.

**Tamam sayılması için:**
- Kendi kodunuz ile kütüphane aynı enlem, boylam ve uydu sayısını veriyor.

### Görev 39 — GPS kaydedici
**Parçalar:** Uno, NEO-6M, SD kart modülü, LED, direnç
**Öğrenilecek:** SD karta dosya yazma, CSV formatı

**Görev:** Her 2 saniyede bir konumu SD karttaki `log.csv` dosyasına bir satır olarak ekleyin: `saat,enlem,boylam,uydu`. GPS'in fix'i yokken LED yanıp sönsün ve dosyaya yazılmasın; fix varken LED sabit yansın.

**Yeni kavram — CSV:** Değerlerin virgülle ayrıldığı, her satırın bir kayıt olduğu metin dosyası. Excel ile doğrudan açılabilir.

**Bağlantı:**
- GPS: Görev 38 ile aynı (NEO-6M `RX` 3,3 V mantıklı olduğundan 5 V Uno pinine doğrudan bağlanınca sarı `logic-voltage` uyarısı çıkar; gerçek donanımda 1 kΩ + 2 kΩ gibi gerilim bölücü gerekir)
- SD kart modülü `VCC` → 5V, `GND` → GND, `CS` → pin 10, `SCK` → 13, `MOSI` → 11, `MISO` → 12
- LED → pin 7 (dirençle)

**Nasıl yapılır:**
1. `SD.h` kütüphanesini ekleyin. `setup()` içinde kartı CS = pin 10 ile başlatın; başarısız olursa `SD KART YOK` yazıp durun.
2. Dosya ilk kez oluşturuluyorsa en üste başlık satırını (`saat,enlem,boylam,uydu`) yazın.
3. Her kayıtta `log.csv` dosyasını yazma modunda açın, bir satır ekleyin ve dosyayı kapatın. Dosyayı her seferinde kapatmak, güç giderse verinin kaybolmamasını sağlar.
4. Konum için `TinyGPSPlus` kullanın; konumun geçerli olup olmadığını (fix var mı) kütüphaneden sorun. **İpucu:** Fix sonradan kaybolduğunda yalnız `isValid()` yeterli olmayabilir; fix kaybını anlamak için konumun yaşını (`age()`) da kontrol edin.

**Tamam sayılması için:**
- Dosyaya 2 saniyede bir yeni satır ekleniyor, başlık satırı bir kez var.
- Fix durumuna göre LED doğru davranıyor.

*İnceleme için hazır örnek: `gps-logger` (not: bu örnek görevden farklı pinler ve dosya adı kullanır; örnek yalnızca fikir verir, pinleri ve dosya adını görevdeki gibi kurun)*

---

## BÖLÜM 6 — İki kart arası haberleşme

Bu bölümden itibaren devrede **iki kart** olur. İki kartlı proje kurmak için:
1. `Yeni…` ile bir Uno projesi açın.
2. Parça listesinin `Kartlar` kategorisinden ikinci bir Uno ekleyin.
3. Her karta tıklayıp özellik panelindeki **Ad (ID)** alanından verici kartı `tx`, alıcı kartı `rx` olarak yeniden adlandırın.
4. Kod editörünün üstünde her kart için ayrı bir sekme vardır; her kartın kodunu kendi sekmesine yazın (`tx` ve `rx`).
5. Kaydettiğinizde her kartın kodu kendi `.ino` dosyasına yazılır.

İki kartlı hazır örneğin nasıl kurulduğunu görmek için `lora-link` örneğini açıp inceleyin.

### Görev 40 — İki Uno'yu kabloyla konuşturun
**Parçalar:** 2 Uno, buton, LED, direnç
**Öğrenilecek:** UART, TX/RX çapraz bağlantı, `SoftwareSerial`, ortak GND

**Görev:** Verici karttaki butona basılınca alıcı karttaki LED yansın, bırakılınca sönsün.

**Bağlantı:**
- `tx` kartı pin 11 (yazılım seri TX) → `rx` kartı pin 10 (yazılım seri RX)
- `rx` kartı pin 11 → `tx` kartı pin 10 (bu görevde kullanılmayacak ama çapraz bağlamayı alışkanlık edinin)
- `tx` kartı GND → `rx` kartı GND (**şart**)
- Buton → `tx` kartı pin 2 ve GND
- LED → `rx` kartı pin 9 (dirençle)

**Nasıl yapılır:**
1. İki kartta da `SoftwareSerial.h` ile pin 10 (RX) ve pin 11 (TX) üzerinde 9600 hızında ikinci bir seri port açın. Normal `Serial`'ı Seri Monitör için kullanmaya devam edin.
2. Verici: buton durumu değiştiğinde basılıysa `1`, bırakıldıysa `0` karakterini bu porttan göndersin.
3. Alıcı: porttan okunacak karakter varsa okusun; `1` ise LED'i yaksın, `0` ise söndürsün. Aldığı her karakteri Seri Monitör'e de yazsın.
4. Çalıştırın ve deneyin.
5. İki kart arasındaki GND telini söküp tekrar deneyin. Ne olduğunu ve nedenini not edin.
6. Alıcının baud hızını 4800 yapıp tekrar deneyin. Ne olduğunu not edin. Sonra düzeltin.

**Tamam sayılması için:**
- Buton karşı karttaki LED'i gecikmesiz kontrol ediyor.
- GND'nin ve baud hızının neden iki tarafta uyuşması gerektiğini açıklayabiliyorsunuz.

### Görev 41 — Checksum'lı paket formatı
**Parçalar:** 2 Uno, potansiyometre, buton, I2C LCD 16x2
**Öğrenilecek:** ikili paket, başlık baytı, checksum, bayt bayt okuyan durum makinesi

**Görev:** Verici, potansiyometre değerini ve buton durumunu her 100 ms'de bir **ikili paket** olarak göndersin. Alıcı değerleri LCD'de göstersin; bozuk paketleri atsın ve kaç bozuk paket geldiğini saysın.

Paket formatı (kod yazmadan önce bu tabloyu kâğıda da yazın):

| Bayt sırası | Alan | Değer |
|---|---|---|
| 0 | Başlık | Her zaman `0xAA` (paketin başladığını gösterir) |
| 1 | Uzunluk | Veri kısmının bayt sayısı (burada 3) |
| 2 | Pot (yüksek bayt) | Pot değerinin üst 8 biti |
| 3 | Pot (düşük bayt) | Pot değerinin alt 8 biti |
| 4 | Buton | 0 ya da 1 |
| 5 | Checksum | Bayt 1'den 4'e kadar hepsinin XOR'u |

**Neden ikili paket?** `"1023,1\n"` metni 7 bayttır; aynı bilgi ikili olarak 3 bayttır. Kablosuz haberleşmede her bayt zaman ve enerji demektir.

**Neden iki bayt?** Bir bayt en fazla 255 tutar. Pot değeri 1023'e kadar çıktığı için iki bayta bölünür:
- Yüksek bayt = değer / 256 (tam sayı bölmesi; yani değeri 8 bit sağa kaydırmak)
- Düşük bayt = değer mod 256 (bölümden kalan; yani alt 8 bit)
- Alıcıda birleştirme: değer = yüksek bayt × 256 + düşük bayt
- Örnek: 1023 → yüksek = 3, düşük = 255 → 3 × 256 + 255 = 1023

**Bağlantı:** Görev 40'taki gibi iki kart; potansiyometre ve buton `tx`'te, LCD `rx`'te.

**Nasıl yapılır:**
1. Verici: 6 baytlık bir dizi doldurun, checksum'ı hesaplayın (bayt 1'den 4'e kadar hepsinin XOR'u; XOR için C++'taki `^` işlecini araştırın) ve 6 baytı tek seferde gönderin.
2. Alıcı: Baytlar tek tek gelir; paketin neresinde olduğunuzu bilmeniz gerekir. Bir durum makinesi yazın:
   - `BASLIK_BEKLE`: `0xAA` gelene kadar gelen her baytı atın.
   - `UZUNLUK_OKU`: uzunluğu okuyun (3 değilse `BASLIK_BEKLE`'ye dönün).
   - `VERI_OKU`: veri baytlarını biriktirin.
   - `CHECKSUM_OKU`: checksum'ı kendiniz hesaplayıp gelenle karşılaştırın. Tutuyorsa değerleri LCD'ye yazın; tutmuyorsa bozuk paket sayacını artırın. Her iki durumda da `BASLIK_BEKLE`'ye dönün.
3. LCD'nin ilk satırında `Pot:1023 Btn:1`, ikinci satırında `Bozuk: 0` yazsın.
4. Test: vericide checksum'ı bilerek yanlış hesaplayın (örneğin sonuna `+ 1` ekleyin). Alıcının değerleri güncellemediğini ve bozuk sayacının arttığını görün. Sonra düzeltin.

**Tamam sayılması için:**
- Değerler doğru geliyor; bozuk paketler reddedilip sayılıyor.
- Paket formatı tablosu yazılmış.
- **Bu kodu temiz ve fonksiyonlara ayrılmış yazın; LoRa görevlerinde aynen tekrar kullanacaksınız.**

### Görev 42 — nRF24L01 ile kablosuz kumanda
**Parçalar:** 2 Uno, 2 nRF24L01, analog joystick, servo, LED, direnç
**Öğrenilecek:** 2,4 GHz kablosuz modül, kablosuz güvenli durum (failsafe)

**Görev:** Verici karttaki joystick'in yatay ekseni alıcı karttaki servoyu 0–180° döndürsün; joystick'in butonu alıcıdaki LED'i yaksın. Alıcı 1 saniye boyunca paket alamazsa servoyu ortaya (90°) alsın ve LED'i yakıp söndürsün (bağlantı koptu uyarısı).

**Yeni kavramlar:**
- **nRF24L01:** 2,4 GHz'de (Wi-Fi ile aynı bant) çalışan, ucuz ve hızlı kablosuz modül. SPI ile bağlanır. 3,3 V ile çalışır.
- **Joystick:** İki potansiyometre (yatay `HORZ`, dikey `VERT`) ve bir butondan (`SEL`) oluşur.
- **Failsafe (güvenli durum):** Bağlantı koptuğunda sistemin kendini güvenli bir duruma alması. Dronlarda ve RC araçlarda hayati önemdedir.

**Bağlantı (her iki kartta):**
- nRF24 `VCC` → **3.3V**, `GND` → GND
- `CE` → pin 9, `CSN` → pin 8, `SCK` → 13, `MOSI` → 11, `MISO` → 12
- Vericide joystick `VCC` → 5V, `GND` → GND, `HORZ` → A0, `SEL` → pin 2
- Alıcıda servo `PWM` → pin 6, LED → pin 5 (dirençle)

**Nasıl yapılır:**
1. `RF24.h` kütüphanesini ekleyin; modülü CE = pin 9, CSN = pin 8 ile tanımlayıp başlatın.
2. İki tarafta da aynı 5 karakterlik adresi kullanın (örneğin `00001`).
3. Verici: bu adrese yazma kanalı açın, dinlemeyi kapatın ve her 50 ms'de bir paketi gönderin.
4. Alıcı: aynı adresten okuma kanalı açın, dinlemeye başlayın; veri geldiğinde paketi okuyun. (Kütüphanenin "GettingStarted" örneği bu adımların hepsini gösterir.)
5. Paketi Görev 41'deki mantıkla bir `struct` (birden çok değeri bir arada tutan yapı) olarak tanımlayın: joystick değeri ve buton durumu.
6. Alıcıda son paketin geldiği zamanı tutun; 1 saniyeden fazla geçtiyse failsafe durumuna geçin.
7. Çalışırken verici nRF24'e tıklayıp "Ek mesafe" kaydırıcısını artırın. Bağlantının koptuğu mesafeyi not edin ve failsafe'in devreye girdiğini görün.

**Tamam sayılması için:**
- Joystick servoyu, buton LED'i kontrol ediyor.
- Bağlantı kopunca servo ortaya dönüyor ve LED yanıp sönüyor; bağlantı gelince normal çalışmaya dönüyor.

*İnceleme için hazır örnek: `nrf24-remote`*

### Görev 43 — 433 MHz kumanda
**Parçalar:** 2 Uno, 433 MHz verici, 433 MHz alıcı, 3 buton, 3 LED, 3 direnç
**Öğrenilecek:** tek yönlü basit RF, kod göndererek kumanda

**Görev:** Verici karttaki her buton, alıcı karttaki farklı bir LED'i aç/kapa yapsın.

**Yeni kavram — 433 MHz modüller:** Garaj kapısı ve priz kumandalarında kullanılan çok basit radyo modülleri. Verici yalnızca gönderir, alıcı yalnızca alır (tek yönlü). Her butona bir sayı (kod) atanır; verici bu sayıyı gönderir, alıcı hangi sayının geldiğine bakar.

**Bağlantı:**
- Verici modül `VCC` → 5V, `GND` → GND, `DATA` → `tx` pin 10
- Alıcı modül `VCC` → 5V, `GND` → GND, `DATA` → `rx` pin 2
- Butonlar → `tx` pin 3, 4, 5; LED'ler → `rx` pin 7, 8, 9 (dirençle)

**Nasıl yapılır:**
1. `RCSwitch.h` kütüphanesini kullanın.
2. Verici: göndermeyi pin 10'da açın; butona basılınca 24 bitlik `1001` kodunu gönderin (buton 2 için 1002, buton 3 için 1003).
3. Alıcı: almayı pin 2'nin kesmesinde (kesme numarası 0) açın. Bir kod geldiğinde değerini okuyun, koda göre LED'i değiştirin ve kütüphaneye "okudum" deyip bir sonraki koda hazırlayın.
4. 433 MHz ile nRF24'ü karşılaştıran 3 madde yazın: çift yönlü mü, ne kadar veri gönderebiliyor, menzil.

**Tamam sayılması için:**
- Her buton doğru LED'i kontrol ediyor.
- Karşılaştırma yazılmış.

*İnceleme için hazır örnek: `rf433-remote`*

### Görev 44 — Bluetooth ile telefondan kontrol
**Parçalar:** Uno, HC-06 Bluetooth modülü, Sanal telefon (Bluetooth), LED, direnç
**Öğrenilecek:** Bluetooth seri haberleşme

**Görev:** Telefondan `1` gelince LED yansın, `0` gelince sönsün, `?` gelince LED'in durumunu (`ACIK` / `KAPALI`) geri göndersin. Her geçerli komuta `OK` cevabı gönderin.

**Yeni kavram — HC-06:** Bluetooth üzerinden telefonla seri haberleşme yapan modül. Arduino açısından bir seri porttur: ona yazdığınız telefona gider, telefondan gelen ondan okunur.

**Bağlantı:**
- HC-06 `VCC` → 5V, `GND` → GND, `TXD` → Uno pin 10, `RXD` → Uno pin 11
- **Not (3,3 V mantık düzeyi):** HC-06'nın `RXD` girişi 3,3 V mantıklıdır; 5 V Uno pinine doğrudan bağlanınca simülatörde sarı `logic-voltage` uyarısı çıkar. Gerçek donanımda Uno TX → HC-06 RXD arasına gerilim bölücü (örneğin 1 kΩ + 2 kΩ) gerekir.
- Devreye **Sanal telefon (Bluetooth)** parçasını ekleyin; telefon HC-06'ya kablosuz bağlanır (telefona tıklayıp ayarlarına bakın).
- LED → pin 9 (dirençle)

**Nasıl yapılır:**
1. HC-06 için pin 10 (RX) ve pin 11 (TX) üzerinde 9600 hızında bir `SoftwareSerial` portu açın.
2. Porttan okunacak karakter varsa okuyun ve komuta göre davranın.
3. Her komuta cevap olarak aynı porttan `OK` gönderin.

**Tamam sayılması için:**
- Telefondan gönderilen komutlar LED'i kontrol ediyor ve cevaplar telefona geliyor.

*İnceleme için hazır örnek: `bluetooth-phone`*

---

## BÖLÜM 7 — LoRa

Başlamadan önce `lora-link` örneğini açın, çalıştırın ve örneğin açıklamasındaki denemeleri yapın. Kısım 2'deki "Kablosuz ve LoRa" başlığını tekrar okuyun.

### Görev 45 — İlk LoRa bağlantısı
**Parçalar:** 2 Uno, 2 SX1276 (RA-02) LoRa modülü
**Öğrenilecek:** LoRa modülünü bağlama ve başlatma, RSSI, SNR

**Görev:** Verici her saniye `merhaba 1`, `merhaba 2`, `merhaba 3`, … göndersin. Alıcı gelen metni, RSSI ve SNR değeriyle birlikte Seri Monitör'e yazsın:
```
Alindi: merhaba 17  RSSI: -45 dBm  SNR: 9.5 dB
```
Alıcı sıra numaralarını takip etsin; bir numara atlanırsa `KAYIP: 1 paket` yazsın.

**Bağlantı (her iki kartta):**
- SX1276 `3.3V` → Uno 3.3V, `GND` → GND
- `NSS` → pin 10, `RST` → pin 9, `DIO0` → pin 2
- `MOSI` → 11, `MISO` → 12, `SCK` → 13
- **Not (3,3 V mantık düzeyi):** SX1276'nın veri ve kontrol girişleri 3,3 V mantıklıdır; 5 V Uno pinlerine doğrudan bağlanınca simülatörde sarı `logic-voltage` uyarısı çıkar. Gerçek donanımda Arduino'dan modüle giden hatlarda gerilim bölücü (örneğin 1 kΩ + 2 kΩ) gerekir (bu durum Görev 45–50 arasındaki tüm SX1276 devreleri için geçerlidir).

**Nasıl yapılır:**
1. Önce modülü bilerek 5V'a bağlayıp çalıştırın ve `Uyarılar` sekmesinde ne yazdığını okuyun. SX1276 3,3 V ile çalışır; gerçek hayatta 5 V onu bozar. Sonra 3.3V'a bağlayın.
2. İki kartta da `SPI.h` ve `LoRa.h` kütüphanelerini ekleyin. `setup()` içinde önce modülün pinlerini kütüphaneye bildirin (NSS = 10, RST = 9, DIO0 = 2), sonra modülü 433 MHz'de başlatın. Başlatma başarısız olursa `LoRa baslatilamadi` yazıp programı durdurun.
3. Verici: her saniye bir paket başlatın, içine `merhaba ` ve sayacı yazın, paketi bitirip gönderin.
4. Alıcı: gelen paket var mı diye sürekli kontrol edin. Paket geldiyse içindeki karakterleri tek tek okuyup bir metinde birleştirin; ardından metni, paketin RSSI ve SNR değerleriyle birlikte yazdırın. (Kütüphanenin `LoRaSender` ve `LoRaReceiver` örneklerine bakın.)
5. Sıra numarasını metnin sonundan (`merhaba ` 8 karakterdir, sonrası sayıdır) okuyup sayıya çevirin ve bir öncekiyle karşılaştırın.

**Tamam sayılması için:**
- Alıcıda paketler sıra numarası atlamadan geliyor; RSSI ve SNR yazılıyor.

### Görev 46 — LoRa ayarlarını ve menzili ölçün
**Parçalar:** Görev 45'teki devre
**Öğrenilecek:** SF ve BW'nin menzile ve hıza etkisi

**Görev:** Dört farklı ayar için ölçüm yapıp şu tabloyu doldurun:

| Ayar | Havada kalma süresi (ms) | Bağlantının koptuğu mesafe (km) | Kopmadan hemen önceki RSSI (dBm) |
|---|---|---|---|
| SF7, BW 125 kHz | | | |
| SF9, BW 125 kHz | | | |
| SF12, BW 125 kHz | | | |
| SF9, BW 250 kHz | | | |

**Nasıl yapılır:**
1. Ayarları iki kartta da modül başlatıldıktan sonra yapın: yayılma faktörünü (SF, 7–12) ve bant genişliğini (BW, kHz) ayarlayan kütüphane fonksiyonlarını bulun.
   **Verici ve alıcıda ayarlar aynı olmalı.**
2. Havada kalma süresini vericide ölçün: paketi başlatmadan hemen önce `millis()` değerini kaydedin, paket gönderimi bittikten sonra aradaki farkı Seri Monitör'e yazın.
3. Mesafe için: çalışırken verici LoRa modülüne tıklayın ve "Ek mesafe" kaydırıcısını yavaşça artırın. Alıcıda paketlerin gelmez olduğu mesafeyi ve son gelen paketin RSSI'sini not edin.
4. Her ayar için ölçümü tekrarlayın.
5. Vericide SF12, alıcıda SF9 kullanın. Ne olduğunu not edin.
6. Tabloya bakarak şu soruları yazılı cevaplayın:
   - SF büyüdükçe menzile ve havada kalma süresine ne oluyor? Neden?
   - BW büyüdükçe ne oluyor?
   - Saniyede bir değil saniyede on paket göndermek isteseydiniz hangi ayarı seçerdiniz? 100 km uzağa göndermek isteseydiniz?

**Tamam sayılması için:**
- Tablo dolu ve sorular cevaplanmış.

### Görev 47 — LoRa ile sensör verisi gönderin
**Parçalar:**
- Verici (`tx`): Uno, SX1276, BME280, potansiyometre
- Alıcı (`rx`): Uno, SX1276, I2C LCD 16x2

**Öğrenilecek:** gerçek veriyi ikili paketle kablosuz göndermek

**Görev:** Verici sıcaklık, basınç ve potansiyometre değerini her 2 saniyede bir LoRa ile göndersin. Alıcı bunları ve RSSI'yi LCD'de göstersin:
```
23.45C 1013.2hPa
Pot:512 -52dBm
```

**Nasıl yapılır:**
1. Görev 41'deki paket formatını kullanın, **metin göndermeyin**. Veri alanını genişletin:
   - Sıcaklık: 2 bayt. Ondalıklı sayı yerine 100 ile çarpılmış tam sayı gönderin (23,45 °C → 2345). Eksi sıcaklıklar da olabileceği için işaretli tam sayı (`int16_t`) kullanın.
   - Basınç: 2 bayt. 10 ile çarpılmış değer (1013,2 hPa → 10132).
   - Pot: 2 bayt.
2. Paketin toplam boyutunu bayt olarak hesaplayıp kodun başına yorum olarak yazın. **16 baytı geçmesin.**
3. LoRa ile ikili veri göndermek: paketi başlatın, bayt dizisini tek seferde yazın, paketi bitirin. Alırken baytları tek tek okuyup bir diziye koyun.
4. Alıcıda checksum'ı kontrol edin; tutmayan paketi gösterme.
5. Alıcıda değerleri geri çevirin (2345 → 23,45). **İpucu:** Yukarıdaki LCD biçimi iki haneli eksi sıcaklıklarda (örneğin `-12.34C 1013.2hPa`) 16 karakteri aşar; böyle durumlar için bir ondalık basamak kullanmak ya da birimi kısaltmak gerekir.

**Tamam sayılması için:**
- Alıcı ekranı her paketle güncelleniyor; değerler vericideki sensör kaydırıcılarıyla aynı.
- Paket boyutu yazılmış ve 16 bayttan küçük.

### Görev 48 — Onay (ACK) ve yeniden gönderme
**Parçalar:** Görev 47'deki devre
**Öğrenilecek:** güvenilir iletim, sıra numarası, zaman aşımı, kopya eleme

**Görev:** Paket yolda kaybolsa bile verinin ulaşmasını sağlayın:
1. Vericinin her paketine 1 baytlık bir **sıra numarası** ekleyin (her yeni pakette bir artar, 255'ten sonra 0'a döner).
2. Alıcı, düzgün aldığı her paket için o sıra numarasını içeren kısa bir **ACK paketi** geri göndersin.
3. Verici paketi gönderdikten sonra 500 ms boyunca ACK beklesin. Gelmezse paketi aynen tekrar göndersin. 3 denemede de gelmezse Seri Monitör'e `PAKET KAYBOLDU: #42` yazıp sıradaki pakete geçsin.
4. Alıcı aynı sıra numaralı paketi ikinci kez alırsa (ACK'si yolda kaybolduğu için verici tekrar göndermiştir) LCD'yi güncellemesin, ama ACK'yi yine göndersin.
5. Verici her 10 pakette bir başarı oranını yazsın: `Basari: %90 (9/10), ortalama deneme: 1.3`

**Nasıl yapılır:**
1. Önce vericinin davranışını bir durum makinesi olarak kâğıda çizin: `GONDER` → `ACK_BEKLE` → (ACK geldi) `SONRAKI` / (500 ms doldu) `TEKRAR_GONDER` / (3. deneme) `KAYIP`.
2. LoRa modülü aynı anda hem gönderip hem alamaz. Vericide paket gönderildikten sonra modül kendiliğinden dinlemeye geçmez; ACK beklerken gelen paket var mı diye sürekli kontrol edin. **İpucu:** Alıcı ACK göndermeden önce vericinin alma moduna geçmesine zaman tanımak için kısa bir bekleme (~10–20 ms) gerekebilir.
3. ACK paketi de başlık ve checksum içersin; tipini veri paketinden ayırmak için paketteki "tip" alanını kullanın (örneğin veri = 0x01, ACK = 0x02).
4. Test: "Ek mesafe" kaydırıcısıyla mesafeyi bağlantının koptuğu sınıra yaklaştırın. Yeniden gönderimlerin arttığını ve başarı oranının düştüğünü görün.

**Tamam sayılması için:**
- Sınır mesafede yeniden gönderimler görülüyor.
- Alıcı ekranında hiçbir zaman kopya veri işlenmiyor.
- Başarı oranı ve ortalama deneme sayısı yazılıyor.

### Görev 49 — E32 UART LoRa modülü
**Parçalar:** 2 Uno, 2 EBYTE E32 LoRa modülü, (vericide) BME280, (alıcıda) I2C LCD
**Öğrenilecek:** hazır LoRa modülü, çalışma modları, meşgul (AUX) sinyali

**Görev:** Görev 47'deki sensör verisini bu kez E32 modülleriyle gönderin. Ayrıca açılışta modülün ayarlarını okuyup Seri Monitör'e yazın.

**Yeni kavramlar:**
- **E32:** İçinde LoRa çipi ve kendi işlemcisi olan modül. SX1276'nın aksine SPI ile ayar yapmanız gerekmez: Arduino'ya seri port ile bağlanır, ona yazdığınız baytları karşıdaki E32'ye gönderir, karşıdan gelenleri size verir.
- **M0 ve M1 pinleri:** Modülün çalışma modunu seçer. M0 = 0, M1 = 0 → **normal mod** (veri gönderip alır). M0 = 1, M1 = 1 → **ayar modu** (modülün frekans, hız gibi ayarları okunur/yazılır).
- **AUX pini:** Modül meşgulken (açılırken, gönderirken, mod değiştirirken) LOW olur. Modüle yeni bir şey göndermeden önce AUX'un HIGH olmasını bekleriz.

**Bağlantı (her iki kartta):**
- E32 `VCC` → 5V, `GND` → GND
- E32 `TXD` → Uno pin 10, E32 `RXD` → Uno pin 11 (Uno tarafında pin 10 = RX, pin 11 = TX olan bir `SoftwareSerial` portu, 9600 baud)
- E32 `M0` → pin 7, `M1` → pin 8, `AUX` → pin 6
- **Not (3,3 V mantık düzeyi):** E32'nin `RXD` girişi 3,3 V mantıklıdır; 5 V Uno pinine doğrudan bağlanınca simülatörde sarı `logic-voltage` uyarısı çıkar. Gerçek donanımda Uno TX → E32 RXD arasına gerilim bölücü (örneğin 1 kΩ + 2 kΩ) gerekir.

**Nasıl yapılır:**
1. Modu değiştiren bir fonksiyon yazın: M0 ve M1'i ayarlayın, sonra AUX HIGH olana kadar bekleyin (en fazla 1 saniye; beklemenin sonsuza kadar sürmemesi için zaman aşımı koyun).
2. Ayarları okuma: ayar moduna geçin, modüle 3 bayt gönderin: `0xC1 0xC1 0xC1`. Modül 6 baytlık ayar bilgisiyle cevap verir. Bu baytları hex olarak Seri Monitör'e yazın. Sonra normal moda dönün.
3. Normal modda Görev 47'deki paketi bu seri porttan gönderin. Göndermeden önce AUX'un HIGH olduğunu kontrol edin.
4. Alıcıda gelen baytları Görev 41'deki durum makinesiyle okuyun (E32 baytları seri port gibi tek tek verir).
5. SX1276 ile E32'yi karşılaştıran 3 madde yazın (bağlantı türü, ayarların nasıl yapıldığı, ne kadar kontrol sizde).

**Tamam sayılması için:**
- Açılışta modül ayarları Seri Monitör'de görünüyor.
- Sensör verisi E32 ile alıcıya ulaşıyor ve LCD'de görünüyor.
- Karşılaştırma yazılmış.

### Görev 50 — İki yönlü komut sistemi
**Parçalar:**
- Saha kartı (`tx`): Uno, SX1276, BME280, röle modülü
- Yer istasyonu (`rx`): Uno, SX1276, I2C LCD 16x2

**Öğrenilecek:** iki yönlü kablosuz haberleşme, komut–onay, dinleme penceresi

**Görev:** Yer istasyonunun Seri Monitör'ünden yazılan komutlar LoRa ile saha kartına gitsin:

| Komut | Saha kartı ne yapar | Cevabı |
|---|---|---|
| `RELAY ON` | Röleyi açar | ACK |
| `RELAY OFF` | Röleyi kapatır | ACK |
| `RATE 5000` | Telemetri gönderme aralığını 5000 ms yapar (sayı değişebilir, 1000–60000 arası) | ACK |
| `PING` | Hiçbir şey değiştirmez | `PONG` |

Saha kartı bu arada telemetri (sıcaklık, basınç, röle durumu) göndermeye devam etsin. Yer istasyonu LCD'de son telemetriyi ve son komutun durumunu (`BEKLIYOR` / `ONAYLANDI` / `CEVAP YOK`) göstersin.

**Nasıl yapılır:**
1. Komutları metin olarak değil, ikili paketle gönderin: paket tipini ayırın (örneğin telemetri = 0x01, ACK = 0x02, komut = 0x10, PONG = 0x11) ve komutun parametresini (röle durumu, ms cinsinden aralık) veri alanına koyun.
2. **Dinleme penceresi:** Saha kartı telemetri gönderdikten hemen sonra 300 ms boyunca komut dinlesin. Yer istasyonu bir telemetri paketi alır almaz, bekleyen bir komut varsa hemen göndersin; böylece komut saha kartının dinlediği ana denk gelir.
3. Komut ACK alamazsa yer istasyonu bir sonraki telemetriden sonra tekrar denesin; 3 denemeden sonra `CEVAP YOK` göstersin.
4. Saha kartı geçersiz bir parametre alırsa (örneğin `RATE 10`) komutu uygulamasın ve hata kodu dönsün.
5. Görev 48'deki sıra numarası ve kopya eleme mantığını komutlar için de kullanın: aynı komut iki kez gelirse bir kez uygulayın.

**Tamam sayılması için:**
- Her komut en fazla 2 telemetri aralığı içinde uygulanıp onaylanıyor.
- Geçersiz parametre reddediliyor.
- Telemetri komutlar sırasında da kesintisiz geliyor.

---

## BİTİRME PROJESİ — LoRa telemetri sistemi

**Görev:** Bütün görevlerde yazdığınız parçaları birleştirerek uzaktaki bir saha istasyonundan LoRa ile veri toplayan ve ona komut gönderen eksiksiz bir sistem kurun. Bir dronun yer kontrol istasyonuyla konuşmasının küçük bir benzeridir.

### Saha istasyonu (`tx`) şunları yapacak
1. BME280 ile sıcaklık, basınç ve irtifa ölçecek (Görev 33).
2. NEO-6M GPS ile konum ve uydu sayısı alacak (Görev 38–39).
3. MPU6050 ile pitch ve roll açılarını ölçecek (Görev 29).
4. Uzaktan komutla bir röleyi ve bir servoyu kontrol edecek (Görev 50). Servo komutu: `SERVO 0`–`SERVO 180`.
5. Durum LED'i: GPS fix yokken yanıp sönecek, fix varken sabit yanacak.
6. Telemetriyi ikili paketle, sıra numaralı ve ACK'li gönderecek (Görev 47–48). Gönderim aralığı `RATE` komutuyla değişecek.
7. Yer istasyonundan 10 saniye boyunca hiçbir ACK gelmezse failsafe'e geçecek: röleyi kapatacak, servoyu 90°'ye alacak (Görev 42).

### Yer istasyonu (`rx`) şunları yapacak
1. OLED ya da LCD'de son değerleri, RSSI'yi ve son paketten beri geçen saniyeyi gösterecek.
2. 5 saniye paket gelmezse buzzer ve kırmızı LED ile `BAGLANTI KOPTU` alarmı verecek; bağlantı gelince alarm kendiliğinden kapanacak.
3. Seri Monitör'den `RELAY`, `SERVO`, `RATE`, `PING` komutlarını gönderecek ve sonuçlarını gösterecek.
4. Her telemetri paketini Seri Monitör'e bir CSV satırı olarak yazacak:
   ```
   zaman_ms,sicaklik,basinc,irtifa,enlem,boylam,uydu,pitch,roll,rssi,snr
   ```

### Teslim edilecekler
1. Proje klasörü: `diagram.json`, `tx.ino`, `rx.ino`
2. **Paket formatı belgesi:** her paket tipi için tablo (bayt sırası, alan adı, bayt sayısı, birim, ölçek; örneğin "sıcaklık, 2 bayt, °C × 100").
3. **Durum diyagramları:** saha istasyonu ve yer istasyonu için ayrı ayrı.
4. **Menzil testi:** kullandığınız SF ve BW ayarı, neden onu seçtiğiniz, "Ek mesafe" kaydırıcısıyla bağlantının koptuğu mesafe ve o andaki RSSI.
5. **Seri Monitör'den kopyalanmış CSV kaydı:** en az 30 satır.
6. **Demo:** sistemi çalıştırıp şunları gösterin:
   - Telemetrinin ekranda akması
   - Röle, servo ve `RATE` komutlarının uygulanması
   - Mesafe artırılınca yeniden gönderimler, bağlantı koptuğunda yer istasyonu alarmı ve saha istasyonu failsafe'i
   - Mesafe azaltılınca sistemin kendiliğinden toparlanması

### Tamam sayılması için
- Yukarıdaki maddelerin hepsi çalışıyor.
- `Uyarılar` sekmesinde kırmızı uyarı yok.
- Kod fonksiyonlara ayrılmış, pinler ve ayarlar sabitlerle tanımlı, `loop()` içinde bekleten `delay()` yok.

---

## Ek — Sık yapılan hatalar ve çözümleri

| Belirti | Olası sebep | Ne yapmalı |
|---|---|---|
| LED yanmıyor | LED ters bağlı, direnç yok, GND bağlı değil | Uzun bacak (A) pinden gelen tarafa, kısa bacak (C) GND'ye |
| Buton rastgele davranıyor | Yüzen giriş | `INPUT_PULLUP` kullanın |
| Tek basış birkaç basış sayılıyor | Bounce | Debounce ekleyin (Görev 7) |
| Program butona geç tepki veriyor | `loop()` içinde `delay()` | `millis()` ile yeniden yazın (Görev 9) |
| Seri Monitör'de anlamsız karakterler | Baud hızları farklı | `Serial.begin` ile Seri Monitör aynı hızda olmalı |
| I2C cihaz bulunamıyor | Yanlış adres, SDA/SCL ters, besleme yok | Görev 30'daki tarayıcıyı çalıştırın |
| LCD açık ama yazı yok | Yanlış adres ya da LCD'yi başlatmak / arka ışığı açmak unutulmuş | Tarayıcıyla adresi bulun |
| İki kart haberleşmiyor | TX→RX çapraz değil, GND ortak değil, baud farklı | Üçünü de kontrol edin (Görev 40) |
| Motor dönmüyor | Pil yok, GND ortak değil, ENA'ya PWM verilmemiş | Görev 27'deki bağlantı listesini kontrol edin |
| LoRa alıcı hiçbir şey almıyor | Frekans, SF ya da BW iki tarafta farklı; modül 3,3 V'ta değil; DIO0 bağlı değil | İki taraftaki ayar satırlarını yan yana karşılaştırın |
| LoRa başlatılamıyor | NSS/RST/DIO0 pinleri `setPins` ile uyuşmuyor, SPI telleri yanlış | Bağlantı listesini tek tek kontrol edin |
| Derleme hatası: "... was not declared" | Yazım hatası, eksik `#include` ya da değişken tanımlanmadan kullanılmış | Hata satırındaki adı kontrol edin |
| Derleme hatası: kütüphane bulunamadı | İlk derlemede internet yok | İnternete bağlanıp tekrar derleyin |
