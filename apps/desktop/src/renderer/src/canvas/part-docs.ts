/** Paletteki her parça için Türkçe öğretici doküman verisi. */

export interface PartDoc {
  purpose: string;
  wiring: { pin: string; connect: string }[];
  code: string;
  caution: string[];
}

export const PART_DOCS: Record<string, PartDoc> = {
  // --- Kartlar ---
  'arduino-uno': {
    purpose:
      'ATmega328P tabanlı, 5 V mantık seviyeli en yaygın Arduino geliştirme kartıdır. 14 dijital (6 PWM) ve 6 analog (A0–A5) piniyle öğrenme ve prototipleme projelerinin temelidir.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Sensör ve modüllerin besleme hattı' },
      { pin: 'GND.1 / GND.2 / GND.3', connect: 'Devrenin ortak toprak hattı (0 V)' },
      { pin: '0 (RX) / 1 (TX)', connect: 'USB seri haberleşme (genelde boş bırakılır)' },
      { pin: 'A4 / A5 (veya A4.2 / A5.2)', connect: 'I2C hattı (SDA / SCL)' },
      { pin: '10 / 11 / 12 / 13', connect: 'Donanım SPI (SS / MOSI / MISO / SCK)' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT); // D13 dahili LED
  Serial.begin(9600);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'Dijital pinlerden tek başına en fazla 20 mA (mutlak sınır 40 mA) çek; motor ve röleyi doğrudan pinden sürme.',
      'Mantık seviyesi 5 V’tur; 3,3 V’luk modüllerin (ESP-01, SX1276, MFRC522) besleme ve RX hatlarına dikkat et.',
      'D0 ve D1 USB seri portla paylaşılır; Serial kullanırken bu pinlere başka devre bağlama.',
    ],
  },

  'arduino-nano': {
    purpose:
      'Arduino Uno ile aynı ATmega328P mikrodenetleyiciyi breadboard’a doğrudan takılabilen küçük boyutta sunar. Uno’ya ek olarak yalnızca analog okuma yapan A6 ve A7 pinlerine sahiptir.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Modül besleme hatları' },
      { pin: 'GND.1 / GND.2', connect: 'Ortak toprak hattı' },
      { pin: 'A4 / A5', connect: 'I2C hattı (SDA / SCL)' },
      { pin: '10 / 11 / 12 / 13', connect: 'SPI (SS / MOSI / MISO / SCK)' },
      { pin: 'VIN', connect: '7–12 V harici besleme girişi' },
    ],
    code: `void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, !digitalRead(13));
  delay(500);
}`,
    caution: [
      'A6 ve A7 yalnızca analogRead() destekler; dijital çıkış veya INPUT_PULLUP olarak kullanılamaz.',
      '3.3V çıkışı düşük akımlıdır (~50 mA); Wi-Fi veya yüksek akımlı radyo modülleri için harici 3,3 V regülatör kullan.',
      '5 V mantık seviyeli karttır; LED’leri mutlaka 220 Ω seri dirençle bağla.',
    ],
  },

  'arduino-mega': {
    purpose:
      'ATmega2560 mikrodenetleyicili geniş kapasiteli Arduino kartıdır. 54 dijital pin, 16 analog giriş (A0–A15) ve 4 donanım seri portu (Serial–Serial3) ile çok sensörlü projeler için uygundur.',
    wiring: [
      { pin: '5V / 3.3V', connect: 'Modül beslemeleri' },
      { pin: 'GND.1–GND.5', connect: 'Ortak toprak hattı' },
      { pin: '20 (SDA) / 21 (SCL)', connect: 'I2C hattı (üstteki SDA/SCL ile aynı)' },
      { pin: '50 / 51 / 52 / 53', connect: 'Donanım SPI (MISO / MOSI / SCK / SS)' },
      { pin: '18 (TX1) / 19 (RX1)', connect: 'GPS, Bluetooth veya SBUS için Serial1' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
  Serial1.begin(9600); // D18 TX1, D19 RX1
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'Uno’dan farklı olarak I2C pinleri D20/D21, donanım SPI pinleri ise D50–D53’tür.',
      '5 V mantık seviyesi kullanır; 3,3 V sensör ve radyolarda gerilim uyumuna dikkat et.',
      'Tüm pinlerin toplam akımı 200 mA’i geçmemelidir; motor ve güçlü yükleri harici kaynaktan besle.',
    ],
  },

  'esp32-devkit': {
    purpose:
      'Çift çekirdekli, dahili Wi-Fi ve Bluetooth/BLE destekli 3,3 V geliştirme kartıdır. Yüksek işlem gücü, çoklu donanım UART/SPI/I2C ve iki adet dahili DAC (D25, D26) sunar.',
    wiring: [
      { pin: '3V3', connect: '3,3 V sensör beslemesi' },
      { pin: 'VIN', connect: '5 V USB çıkışı veya 5 V besleme' },
      { pin: 'GND.1 / GND.2', connect: 'Ortak toprak hattı' },
      { pin: 'D21 / D22', connect: 'Varsayılan I2C (SDA / SCL)' },
      { pin: 'D5 / D18 / D19 / D23', connect: 'Varsayılan VSPI (CS / SCK / MISO / MOSI)' },
    ],
    code: `void setup() {
  pinMode(2, OUTPUT); // D2 dahili LED
  Serial.begin(115200);
}

void loop() {
  digitalWrite(2, !digitalRead(2));
  delay(500);
}`,
    caution: [
      'Tüm GPIO pinleri 3,3 V’tur ve 5 V’a dayanıklı değildir; 5 V çıkışlı sensörlerde gerilim bölücü kullan.',
      'D34, D35, VP (GPIO36) ve VN (GPIO39) yalnızca giriştir ve dahili pull-up direnci yoktur.',
      'D12 açılışta (strapping) HIGH olursa flash 1,8 V seçilir ve gerçek kart başlamaz; D2 ve D15 de strapping pinidir.',
      'Wi-Fi açıkken ADC2 pinleri güvenilir ölçüm vermez; analog okuma için ADC1 (D32–D35, VP, VN) tercih et.',
    ],
  },

  'esp32-c3-devkit': {
    purpose:
      'RISC-V çekirdekli, dahili Wi-Fi ve BLE 5.0 destekli kompakt 3,3 V geliştirme kartıdır. Düşük güç tüketimli IoT ve kablosuz sensör projeleri için tasarlanmıştır.',
    wiring: [
      { pin: '3V3.1 / 3V3.2', connect: '3,3 V sensör beslemesi' },
      { pin: '5V.1 / 5V.2', connect: '5 V USB besleme hattı' },
      { pin: 'GND.1–GND.10', connect: 'Ortak toprak hattı' },
      { pin: 'GPIO8 / GPIO9', connect: 'Varsayılan I2C (SDA / SCL)' },
      { pin: 'GPIO4 / GPIO5 / GPIO6 / GPIO7', connect: 'Varsayılan SPI (SCK / MISO / MOSI / CS)' },
    ],
    code: `void setup() {
  pinMode(8, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  digitalWrite(8, HIGH);
  delay(500);
  digitalWrite(8, LOW);
  delay(500);
}`,
    caution: [
      'GPIO pinleri 3,3 V mantık seviyesindedir; doğrudan 5 V sinyal uygulanmamalıdır.',
      'GPIO9 açılışta (BOOT) LOW çekilirse kart indirme moduna girer ve program çalışmaz.',
      'Analog giriş için ADC1 pinlerini (GPIO0–GPIO4) kullan.',
    ],
  },

  'pi-pico': {
    purpose:
      'RP2040 çift çekirdekli mikrodenetleyicili, 3,3 V mantık seviyeli geliştirme kartıdır. Esnek çevre birimi yönlendirmesi (UART/I2C/SPI), 12-bit ADC (GP26–GP28) ve her GPIO’da PWM desteği sunar.',
    wiring: [
      { pin: '3V3', connect: '3,3 V sensör beslemesi' },
      { pin: 'VBUS / VSYS', connect: '5 V USB hattı / sistem beslemesi' },
      { pin: 'GND.1–GND.7 / AGND', connect: 'Ortak toprak / analog toprak' },
      { pin: 'GP4 / GP5', connect: 'I2C0 (SDA / SCL)' },
      { pin: 'GP26 / GP27 / GP28', connect: 'Analog girişler (ADC0–ADC2)' },
    ],
    code: `void setup() {
  pinMode(LED_BUILTIN, OUTPUT); // GP25 dahili LED
  Serial.begin(115200);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    caution: [
      'Tüm GPIO pinleri 3,3 V’tur; 5 V mantık sinyallerini doğrudan bağlama.',
      'Dahili LED GP25’e bağlıdır ve header pinlerinde dışarı çıkmaz.',
      'ADC referans doğruluğu için analog sensör toprağını AGND’ye bağlamak gürültüyü azaltır.',
    ],
  },

  // --- Temel ---
  led: {
    purpose:
      'Akım doğru yönde aktığında ışık yayan diyottur. Durum göstergesi olarak dijital çıkışla açılıp kapatılabilir veya PWM piniyle parlaklığı ayarlanabilir.',
    wiring: [
      { pin: 'A', connect: '220 Ω direnç üzerinden dijital/PWM pinine (örn. D9)' },
      { pin: 'C', connect: 'GND' },
    ],
    code: `const int LED_PIN = 9;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}`,
    caution: [
      'Mutlaka seri akım sınırlama direnci (5 V için genelde 220 Ω–330 Ω) bağla; dirençsiz LED aşırı akımdan yanar.',
      'Kutupludur: A (anot, uzun bacak) artı tarafa, C (katot, düz kenar) GND tarafına bakar; ters bağlanırsa yanmaz.',
      'Kırmızı/sarı LED ~2,0 V, mavi/beyaz LED ~3,0 V ileri gerilim düşürür; parlaklık için PWM (~) pinleri gerekir.',
    ],
  },

  resistor: {
    purpose:
      'Devredeki akımı sınırlamak, gerilim bölücü kurmak veya giriş pinlerini belirli seviyede tutmak (pull-up / pull-down) için kullanılır. Yönsüzdür.',
    wiring: [
      { pin: '1', connect: 'Kaynak veya sinyal pini (örn. D9)' },
      { pin: '2', connect: 'Yük veya referans ucu (örn. LED A ucu)' },
    ],
    code: `// 5V -> 10 kΩ -> A0 -> 10 kΩ -> GND gerilim bolucu (~2.5 V)
void setup() {
  Serial.begin(9600);
}

void loop() {
  float v = analogRead(A0) * (5.0 / 1023.0);
  Serial.println(v, 2);
  delay(500);
}`,
    caution: [
      'LED için 220 Ω–330 Ω, pull-up/pull-down için 10 kΩ, 1-Wire (DS18B20) için 4,7 kΩ tipik değerlerdir.',
      'Çok küçük direnci doğrudan 5 V–GND arasına bağlama: P = V²/R hesabıyla 5 V’ta 100 Ω altı 0,25 W direnci aşırı ısıtır.',
    ],
  },

  'rgb-led': {
    purpose:
      'Tek kılıfta kırmızı (R), yeşil (G) ve mavi (B) üç ayrı LED barındırır. Üç PWM piniyle karıştırılarak istenen renk elde edilir.',
    wiring: [
      { pin: 'R', connect: '220 Ω direnç → D9 (PWM)' },
      { pin: 'G', connect: '220 Ω direnç → D10 (PWM)' },
      { pin: 'B', connect: '220 Ω direnç → D11 (PWM)' },
      { pin: 'COM', connect: 'Ortak katot ise GND, ortak anot ise 5V' },
    ],
    code: `void setColor(byte r, byte g, byte b) {
  analogWrite(9, r);
  analogWrite(10, g);
  analogWrite(11, b);
}

void setup() {
  pinMode(9, OUTPUT); pinMode(10, OUTPUT); pinMode(11, OUTPUT);
}

void loop() {
  setColor(255, 0, 80); // pembe (ortak katot)
  delay(1000);
  setColor(0, 180, 255); // camgobegi
  delay(1000);
}`,
    caution: [
      'COM ucuna tek direnç yerine R, G ve B bacaklarının her birine ayrı 220 Ω seri direnç koy.',
      'Ortak anot seçiliyse COM 5V’a bağlanır ve renk değerleri terslenir: analogWrite(pin, 255 - deger).',
    ],
  },

  'led-bar-graph': {
    purpose:
      'Yan yana dizilmiş 10 bağımsız LED’den oluşan çubuk göstergedir. Ses seviyesi, pil yüzdesi veya sensör şiddetini görselleştirmek için kullanılır.',
    wiring: [
      { pin: 'A1–A10', connect: 'Her biri ayrı 220 Ω direnç üzerinden D2–D11' },
      { pin: 'C1–C10', connect: 'GND' },
    ],
    code: `const int PINS[10] = {2, 3, 4, 5, 6, 7, 8, 9, 10, 11};

void setup() {
  for (int i = 0; i < 10; i++) pinMode(PINS[i], OUTPUT);
}

void loop() {
  int level = map(analogRead(A0), 0, 1023, 0, 10);
  for (int i = 0; i < 10; i++) digitalWrite(PINS[i], i < level ? HIGH : LOW);
  delay(50);
}`,
    caution: [
      'Her segment ayrı LED’dir; her anot/katot hattına ayrı 220 Ω direnç bağla, yoksa akım sınırı aşılır.',
      '10 LED aynı anda 15 mA çekerse toplam ~150 mA eder; kartın toplam pin akım sınırını (200 mA) aşmamaya dikkat et.',
    ],
  },

  neopixel: {
    purpose:
      'Dahili WS2812B sürücülü tek adreslenebilir RGB LED’dir. Tek bir veri pini (DIN) üzerinden 24-bit renk alır ve DOUT ucundan sonraki LED’lere aktarır.',
    wiring: [
      { pin: 'VDD', connect: '5V' },
      { pin: 'VSS', connect: 'GND' },
      { pin: 'DIN', connect: '330 Ω–470 Ω direnç üzerinden D6' },
      { pin: 'DOUT', connect: 'Sonraki NeoPixel DIN pini (isteğe bağlı)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

Adafruit_NeoPixel px(1, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  px.begin();
}

void loop() {
  px.setPixelColor(0, px.Color(0, 150, 255));
  px.show();
  delay(500);
}`,
    caution: [
      'Tekli NeoPixel besleme pinlerinin adı VDD ve VSS’tir (VCC/GND değildir).',
      'Zamanlama hassastır (800 kHz); px.show() sırasında kesmeler geçici olarak kapatılır.',
      'Çok sayıda LED zincirlenirse her LED tam beyazda ~60 mA çeker; harici 5 V kaynak gerekir.',
    ],
  },

  'neopixel-ring': {
    purpose:
      'Dairesel dizilmiş WS2812B adreslenebilir RGB LED halkasıdır. Tek dijital pinle animasyonlar, saat kadranı veya durum halkası oluşturulur.',
    wiring: [
      { pin: 'VCC', connect: '5V (çok LED için harici 5 V kaynak)' },
      { pin: 'GND', connect: 'GND (harici kaynakla ortak)' },
      { pin: 'DIN', connect: '330 Ω–470 Ω direnç üzerinden D6' },
      { pin: 'DOUT', connect: 'Sonraki halka/şerit DIN pini (isteğe bağlı)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

const int COUNT = 16;
Adafruit_NeoPixel ring(COUNT, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  ring.begin();
  ring.setBrightness(60);
}

void loop() {
  for (int i = 0; i < COUNT; i++) {
    ring.clear();
    ring.setPixelColor(i, ring.Color(255, 80, 0));
    ring.show();
    delay(80);
  }
}`,
    caution: [
      '16 LED tam beyazda ~960 mA çekebilir; Uno’nun 5V pinini zorlamamak için parlaklığı düşür veya harici 5 V güç kaynağı kullan.',
      'Harici 5 V kaynak kullanırken besleme uçlarına 1000 µF kondansatör ve Arduino ile ortak GND bağla.',
      'Veri girişini mutlaka DIN ucuna bağla; DOUT yalnızca zincirleme çıkışıdır.',
    ],
  },

  'neopixel-matrix': {
    purpose:
      'Satır ve sütun düzeninde dizilmiş adreslenebilir WS2812B LED matrisi veya şerididir. Piksel grafikleri, kayan yazı ve renk efektleri için tek veri hattıyla sürülür.',
    wiring: [
      { pin: 'VCC', connect: 'Harici 5 V güç kaynağı (küçük parlaklıkta 5V)' },
      { pin: 'GND', connect: 'GND (Arduino ve güç kaynağı ortak)' },
      { pin: 'DIN', connect: '330 Ω–470 Ω direnç üzerinden D6' },
      { pin: 'DOUT', connect: 'Sonraki matris DIN pini (isteğe bağlı)' },
    ],
    code: `#include <Adafruit_NeoPixel.h>

const int W = 8, H = 8;
Adafruit_NeoPixel mat(W * H, 6, NEO_GRB + NEO_KHZ800);

void setup() {
  mat.begin();
  mat.setBrightness(40);
}

void loop() {
  mat.clear();
  mat.setPixelColor(3 * W + 3, mat.Color(0, 255, 100));
  mat.show();
  delay(500);
}`,
    caution: [
      '8×8 (64 LED) matris tam beyazda ~3,8 A çekebilir; mutlaka harici 5 V kaynak kullan ve parlaklığı sınırla.',
      'Parça özelliklerindeki “Düzen” (satır satır / zikzak) seçimine göre tek sayılı satırlarda sütun sırası ters dönebilir.',
      'Her piksel Uno SRAM’inde 3 bayt yer kaplar; büyük matrislerde bellek sınırına dikkat et.',
    ],
  },

  breadboard: {
    purpose:
      'Lehim yapmadan devre kurmaya yarayan 830 delikli prototipleme tahtasıdır. Orta sütunlarda beşer delik dikey (a–e ve f–j), üst/alt güç rayları ise yatay olarak birbirine bağlıdır.',
    wiring: [
      { pin: 'tp1–tp50 / bp1–bp50 (+)', connect: 'Kırmızı güç rayı (5V veya 3.3V)' },
      { pin: 'tn1–tn50 / bn1–bn50 (−)', connect: 'Mavi toprak rayı (GND)' },
      { pin: 'a1–e63 / f1–j63', connect: 'Aynı sütun numarasındaki 5 delik kendi içinde kısa devredir' },
    ],
    code: `// Breadboard pasif baglanti tahtasidir, kod gerektirmez.
// Ornek: 5V -> tp1, GND -> tn1 raylarina verip parcalari buradan besle.
void setup() {}
void loop() {}`,
    caution: [
      'Ortadaki oluk a–e ile f–j yarılarını elektriksel olarak ayırır; entegre ve butonları bu oluğun üzerine ortalayarak tak.',
      'Üst (+/−) ve alt (+/−) güç rayları birbirine kendiliğinden bağlı değildir; her ikisini kullanacaksan kablo ile köprüle.',
      'Yüksek akımlı motor hatlarını (1 A+) breadboard raylarından geçirme.',
    ],
  },

  battery: {
    purpose:
      'Motor sürücüler, servolar ve yüksek akımlı yükler için ayarlanabilir harici DC güç kaynağıdır (0–48 V). Arduino regülatörünü zorlamadan ayrı güç hattı sağlar.',
    wiring: [
      { pin: '+', connect: 'Motor sürücünün VMOT / 12V / VIN veya servo V+ girişi' },
      { pin: '-', connect: 'Sürücü GND ve Arduino GND (ortak toprak)' },
    ],
    code: `// Harici batarya dogrudan kodla kontrol edilmez;
// L298N, A4988 veya motor kalkaninin guc girisine baglanir.
void setup() {}
void loop() {}`,
    caution: [
      'Bataryanın eksi (−) ucunu mutlaka Arduino’nun GND piniyle birleştir; ortak toprak olmadan kontrol sinyalleri çalışmaz.',
      'Gerilimi bağladığın parçanın sınırına göre ayarla: SG90 servo 5–6 V, AX-12A 9–12 V, A4988 VMOT 8–35 V.',
      '5 V üstü bataryayı kesinlikle Arduino’nun 5V pinine veya 3,3 V modüllere doğrudan bağlama.',
    ],
  },

  // --- Giriş ---
  pushbutton: {
    purpose:
      'Basılı tutulduğu sürece iki yanını birleştiren anlık (tactile) anahtardır. Kullanıcı girişi, menü kontrolü veya kesme tetikleme için kullanılır.',
    wiring: [
      { pin: '1.l (veya 1.r)', connect: 'D2 (INPUT_PULLUP ile)' },
      { pin: '2.l (veya 2.r)', connect: 'GND' },
    ],
    code: `const int BTN = 2;

void setup() {
  pinMode(BTN, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  if (digitalRead(BTN) == LOW) {
    Serial.println("Basildi");
    delay(200); // basit debounce
  }
}`,
    caution: [
      '1.l–1.r kendi arasında, 2.l–2.r kendi arasında sürekli bağlıdır; devreyi 1 tarafı ile 2 tarafı arasına kur.',
      'INPUT_PULLUP kullanılmazsa pin boşta (floating) kalır ve rastgele değer okur; alternatif olarak 10 kΩ harici pull-down ekle.',
      'Mekanik kontak sıçraması (bounce) nedeniyle tek basış birden fazla tetiklenebilir; 20–50 ms yazılımsal debounce uygula.',
    ],
  },

  potentiometer: {
    purpose:
      'Döndürüldükçe orta ucunda (SIG) 0 ile VCC arasında sürekli değişen analog gerilim üreten ayarlı dirençtir. Hız, parlaklık, açı veya eşik ayarı için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'SIG', connect: 'A0' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // 0..1023
  int pct = map(raw, 0, 1023, 0, 100);
  Serial.println(pct);
  delay(100);
}`,
    caution: [
      'SIG (orta uç) mutlaka analog giriş pinine (A0–A5) bağlanmalıdır; VCC ve GND’yi ters bağlamak yalnızca dönüş yönünü ters çevirir.',
      'Çok düşük dirençli (örn. <500 Ω) potansiyometre gereksiz akım çeker; 10 kΩ standart ve ideal değerdir.',
    ],
  },

  'ky-040': {
    purpose:
      'Sonsuz dönebilen, dönüş yönü ve adım sayısını kare dalga faz farkıyla (CLK, DT) bildiren artımlı döner enkoderdir. Üzerinde basılabilir bir de buton (SW) bulunur.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CLK', connect: 'D2' },
      { pin: 'DT', connect: 'D3' },
      { pin: 'SW', connect: 'D4' },
    ],
    code: `const int CLK = 2, DT = 3, SW = 4;
int lastClk = HIGH, pos = 0;

void setup() {
  pinMode(CLK, INPUT); pinMode(DT, INPUT); pinMode(SW, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int clk = digitalRead(CLK);
  if (clk != lastClk && clk == LOW) {
    pos += (digitalRead(DT) != clk) ? 1 : -1;
    Serial.println(pos);
  }
  lastClk = clk;
}`,
    caution: [
      'Modüldeki dahili 10 kΩ pull-up dirençleri VCC’ye bağlıdır; VCC bağlanmazsa CLK, DT ve SW boşta kalır.',
      'Hızlı dönüşlerde adım kaçırmamak için CLK pinini dış kesmeye (Uno’da D2 veya D3) bağlayabilirsin.',
      'Mekanik kontak sıçraması (bounce) yapabilir; loop içinde uzun delay() kullanma.',
    ],
  },

  'analog-joystick': {
    purpose:
      'İki eksenli (yatay HORZ, dikey VERT) 10 kΩ potansiyometre ve ortasında basılabilir bir butondan (SEL) oluşan kumanda modülüdür. Robot yönlendirme ve menü kontrolünde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'HORZ', connect: 'A0' },
      { pin: 'VERT', connect: 'A1' },
      { pin: 'SEL', connect: 'D2 (INPUT_PULLUP)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  int x = analogRead(A0); // orta ~512
  int y = analogRead(A1);
  bool btn = digitalRead(2) == LOW;
  Serial.print(x); Serial.print(","); Serial.print(y);
  Serial.print(" BTN="); Serial.println(btn);
  delay(150);
}`,
    caution: [
      'SEL butonunda dahili pull-up direnci yoktur; mutlaka pinMode(2, INPUT_PULLUP) kullan, basılınca LOW okunur.',
      'Orta konum tam 512 olmayabilir; kodda 490–535 arası küçük bir ölü bölge (deadzone) bırak.',
    ],
  },

  'membrane-keypad': {
    purpose:
      '4 satır (R1–R4) ve 4 sütundan (C1–C4) oluşan 16 tuşlu matris tuş takımıdır. Şifre girişi, hesap makinesi ve menü seçimi için 8 dijital pinle taranır.',
    wiring: [
      { pin: 'R1 / R2 / R3 / R4', connect: 'D9 / D8 / D7 / D6' },
      { pin: 'C1 / C2 / C3 / C4', connect: 'D5 / D4 / D3 / D2' },
    ],
    code: `#include <Keypad.h>

const byte ROWS = 4, COLS = 4;
char keys[ROWS][COLS] = {
  {'1','2','3','A'}, {'4','5','6','B'},
  {'7','8','9','C'}, {'*','0','#','D'}
};
byte rowPins[ROWS] = {9, 8, 7, 6};
byte colPins[COLS] = {5, 4, 3, 2};
Keypad kp(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

void setup() { Serial.begin(9600); }

void loop() {
  char k = kp.getKey();
  if (k) Serial.println(k);
}`,
    caution: [
      'Matriste diyot bulunmadığından aynı anda 3 köşe tuşuna basılırsa hayalet tuş (ghosting) algılanabilir.',
      'D0 ve D1 pinlerini Serial ile çakışmaması için tuş takımına atama.',
    ],
  },

  'ir-remote': {
    purpose:
      'NEC protokolüyle 38 kHz kızılötesi komut gönderen 21 tuşlu kumandadır. Kablo bağlantısı yoktur; tuşlara tıklandığında 8 m menzil içindeki IR alıcıya (ir-receiver) sinyal yollar.',
    wiring: [],
    code: `// Kumandanın kablosu yoktur; sinyali okumak icin devreye IR alici (ir-receiver) ekle.
#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(2, ENABLE_LED_FEEDBACK);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
}`,
    caution: [
      'Tek başına çalışmaz; devrede beslenmiş bir IR alıcı (ir-receiver) modülü bulunmalıdır.',
      'Tuş basılı tutulursa her 108 ms’de bir NEC tekrar (repeat) kodu gönderir.',
    ],
  },

  'slide-switch': {
    purpose:
      'Ortak ucu (2) sağa veya sola kaydırarak 1 ya da 3 numaralı uca bağlayan iki konumlu (SPDT) kalıcı anahtardır. Mod seçimi ve güç/sinyal yönlendirmede kullanılır.',
    wiring: [
      { pin: '2', connect: 'D2 (INPUT_PULLUP ile ortak uç)' },
      { pin: '1', connect: 'GND (konum 0 iken LOW)' },
      { pin: '3', connect: 'Boş (veya başka bir sinyal yolu)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  Serial.println(digitalRead(2) == LOW ? "SOL (1)" : "SAG (3)");
  delay(250);
}`,
    caution: [
      'Ortak uç ortadaki 2 numaralı pindir; 1 ve 3 hiçbir zaman doğrudan birbirine bağlanmaz.',
      '1’i 5V’a, 3’ü GND’ye bağlarsan 2 numaralı uç doğrudan HIGH/LOW seçici olur; geçiş anında kısa devre yapmaz (break-before-make).',
    ],
  },

  'dip-switch-8': {
    purpose:
      'Tek gövdede 8 bağımsız aç/kapa anahtarı barındırır. Cihaz adresi, mod biti veya ikili (binary) ayar seçmek için kullanılır.',
    wiring: [
      { pin: '1a–8a', connect: 'D2–D9 (INPUT_PULLUP ile)' },
      { pin: '1b–8b', connect: 'GND' },
    ],
    code: `void setup() {
  for (int p = 2; p <= 9; p++) pinMode(p, INPUT_PULLUP);
  Serial.begin(9600);
}

void loop() {
  byte mask = 0;
  for (int i = 0; i < 8; i++)
    if (digitalRead(2 + i) == LOW) mask |= (1 << i);
  Serial.println(mask, BIN);
  delay(300);
}`,
    caution: [
      'n numaralı anahtar yalnızca na ile nb uçlarını birleştirir; anahtarlar birbirinden bağımsızdır.',
      'INPUT_PULLUP kullanırken ON konumu LOW olarak okunur; pull-up yoksa açık anahtar pini boşta kalır.',
    ],
  },

  // --- Sensörler ---
  'hc-sr04': {
    purpose:
      '40 kHz ultrasonik ses dalgasıyla 2–400 cm arası temassız mesafe ölçen sensördür. TRIG pinine verilen darbe sonrası ECHO pininin HIGH kalma süresi mesafeyi verir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'TRIG', connect: 'D9' },
      { pin: 'ECHO', connect: 'D10' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `const int TRIG = 9, ECHO = 10;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  Serial.begin(9600);
}

void loop() {
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 30000);
  Serial.print(us * 0.0343 / 2.0); Serial.println(" cm");
  delay(100);
}`,
    caution: [
      'Standart HC-SR04 5 V besleme ister; 3,3 V’ta düzgün çalışmaz.',
      'ECHO çıkışı 5 V’tur; ESP32 veya Pi Pico’ya bağlarken 1 kΩ + 2 kΩ gerilim bölücü kullan.',
      'Ölçümler arasında en az 60 ms bekle ve pulseIn() çağrısına zaman aşımı (örn. 30000 µs) ver.',
    ],
  },

  pir: {
    purpose:
      'Pasif kızılötesi (HC-SR501) hareket sensörüdür. Görüş alanında ısı/hareket algıladığında OUT pinini ayarlanan bekleme süresi boyunca HIGH yapar.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'OUT', connect: 'D2' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, digitalRead(2));
}`,
    caution: [
      'Besleme 5 V (en az 4,5 V) olmalıdır; buna karşın OUT çıkışı 3,3 V’tur ve hem 5 V hem 3,3 V kartlarca HIGH okunur.',
      'Gerçek donanımda enerji verildikten sonra ortamı tanıması için 30–60 sn ısınma süresi gerekir.',
    ],
  },

  dht22: {
    purpose:
      '−40..80 °C sıcaklık ve %0..100 bağıl nem ölçen yüksek hassasiyetli dijital sensördür. Tek veri hattı üzerinden özel zamanlamalı 40-bit protokolle haberleşir.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'SDA', connect: 'D2 (VCC ile arasına 10 kΩ pull-up önerilir)' },
      { pin: 'NC', connect: 'Boş bırakılır' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <DHT.h>

DHT dht(2, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) {
    Serial.print(t); Serial.print(" C  ");
    Serial.print(h); Serial.println(" %");
  }
  delay(2000);
}`,
    caution: [
      'Veri pininin adı SDA’dır ancak I2C değildir; herhangi bir dijital pine bağlanır.',
      'SDA ile VCC arasına 4,7 kΩ–10 kΩ pull-up direnci koy; pull-up olmadan sensör yanıtı okunamaz.',
      'Ölçümler arasında en az 2 saniye bekle; daha sık okumada NaN döner.',
    ],
  },

  dht11: {
    purpose:
      '0..50 °C sıcaklık ve %20..90 bağıl nem ölçen ekonomik dijital sensördür. DHT22 ile aynı tek telli protokolü kullanır ancak 1 °C / %1 çözünürlüklüdür.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'SDA', connect: 'D2 (VCC ile arasına 10 kΩ pull-up önerilir)' },
      { pin: 'NC', connect: 'Boş bırakılır' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <DHT.h>

DHT dht(2, DHT11);

void setup() {
  Serial.begin(9600);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (!isnan(t)) {
    Serial.print(t); Serial.print(" C  ");
    Serial.print(h); Serial.println(" %");
  }
  delay(1500);
}`,
    caution: [
      'Veri pini SDA olarak adlandırılmıştır ancak I2C değildir; sıradan bir dijital pine bağla.',
      'SDA–VCC arasına 4,7 kΩ–10 kΩ pull-up direnci ekle.',
      'En az 1 saniye aralıkla oku ve kodda tip olarak DHT11 seç.',
    ],
  },

  ds18b20: {
    purpose:
      '−55..125 °C aralığında 0,0625 °C çözünürlüğe kadar ölçüm yapan 1-Wire dijital sıcaklık sensörüdür. Her sensörün benzersiz 64-bit adresi olduğundan aynı hatta birden fazla sensör bağlanabilir.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'DQ', connect: 'D2 + VCC ile arasına 4,7 kΩ pull-up direnci' },
      { pin: 'GND', connect: 'GND' },
    ],
    code: `#include <OneWire.h>
#include <DallasTemperature.h>

OneWire oneWire(2);
DallasTemperature sensors(&oneWire);

void setup() {
  Serial.begin(9600);
  sensors.begin();
}

void loop() {
  sensors.requestTemperatures();
  Serial.println(sensors.getTempCByIndex(0));
  delay(1000);
}`,
    caution: [
      'DQ ile VCC arasına mutlaka 4,7 kΩ pull-up direnci bağla; hat open-drain çalıştığından dirençsiz haberleşmez.',
      'İlk dönüşüm tamamlanmadan okunan 85 °C açılış değeridir; −127 °C ise bağlantı/pull-up hatası gösterir.',
    ],
  },

  ldr: {
    purpose:
      'Ortam ışık şiddetini (lux) ölçen fotoresans (LDR) ve LM393 karşılaştırıcı modülüdür. AO sürekli analog çıkış, DO ise trimpot eşiğine göre dijital çıkış verir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (isteğe bağlı eşik çıkışı)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int ao = analogRead(A0); // karanlikta yukselir
  int karanlik = digitalRead(2);
  Serial.print("AO="); Serial.print(ao);
  Serial.print(" DO="); Serial.println(karanlik);
  delay(200);
}`,
    caution: [
      'Modülde 10 kΩ direnç VCC–AO, LDR ise AO–GND arasındadır; bu nedenle ışık arttıkça AO değeri düşer, karanlıkta yükselir.',
      'DO eşiği parça özelliklerindeki trimpot kaydırıcısından ayarlanır.',
    ],
  },

  ntc: {
    purpose:
      'Sıcaklık arttıkça direnci düşen 10 kΩ (B=3950) NTC termistör modülüdür. Üzerindeki 10 kΩ seri dirençle gerilim bölücü oluşturarak OUT pininden analog çıkış verir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'OUT', connect: 'A0' },
    ],
    code: `const float BETA = 3950.0;

void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0);
  float c = 1.0 / (log(1.0 / (1023.0 / raw - 1.0)) / BETA + 1.0 / 298.15) - 273.15;
  Serial.print(c, 1); Serial.println(" C");
  delay(500);
}`,
    caution: [
      'NTC doğrusal değildir; analogRead() değerini doğrudan dereceye çarpmak yerine Beta (Steinhart-Hart) formülünü kullan.',
      'raw değeri 0 veya 1023 olursa logaritma tanımsız olur; sınır kontrolü eklemek güvenlidir.',
    ],
  },

  mpu6050: {
    purpose:
      '3 eksen ivmeölçer, 3 eksen jiroskop ve dahili sıcaklık sensörü içeren 6 eksenli I2C IMU (GY-521) modülüdür. Denge robotları, drone ve eğim ölçümünde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'AD0', connect: 'Boş/GND: 0x68, VCC: 0x69 (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_MPU6050.h>

Adafruit_MPU6050 mpu;

void setup() {
  Serial.begin(9600);
  if (!mpu.begin()) { Serial.println("MPU6050 yok"); while (1); }
}

void loop() {
  sensors_event_t a, g, temp;
  mpu.getEvent(&a, &g, &temp);
  Serial.print(a.acceleration.x); Serial.print(", ");
  Serial.println(g.gyro.z);
  delay(200);
}`,
    caution: [
      'Varsayılan I2C adresi 0x68’dir ve DS3231 RTC ile aynıdır; ikisini birlikte kullanacaksan MPU6050 AD0 pinini HIGH yapıp 0x69 adresini seç.',
      'MPU6050 açılışta uyku modundadır; ham Wire kodu yazıyorsan 0x6B (PWR_MGMT_1) kaydına 0 yazarak uyandır.',
    ],
  },

  bmp280: {
    purpose:
      'Atmosfer basıncı (300–1100 hPa) ve sıcaklık ölçen yüksek hassasiyetli Bosch I2C barometre sensörüdür. İrtifa tahmini ve hava durumu istasyonlarında kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (regülatörlü modülde 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SDO', connect: 'GND: 0x76, VCC: 0x77 (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_BMP280.h>

Adafruit_BMP280 bmp;

void setup() {
  Serial.begin(9600);
  if (!bmp.begin(0x76)) { Serial.println("BMP280 yok"); while (1); }
}

void loop() {
  Serial.print(bmp.readTemperature()); Serial.print(" C  ");
  Serial.print(bmp.readPressure() / 100.0); Serial.println(" hPa");
  delay(1000);
}`,
    caution: [
      'Adafruit_BMP280 varsayılan olarak 0x77 arar; modül 0x76 adresindeyse bmp.begin(0x76) şeklinde belirt.',
      'BMP280 nem ölçmez (çip ID 0x58); nem ölçümü için BME280 kullan.',
      'I2C modunda CSB pini boş veya VCC’de bırakılmalıdır.',
    ],
  },

  bme280: {
    purpose:
      'Sıcaklık, atmosfer basıncı ve bağıl nemi tek çipte ölçen Bosch I2C çevre sensörüdür. Hava istasyonu ve iç mekân izleme projelerinde yaygın kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (regülatörlü modülde 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SDO', connect: 'GND: 0x76, VCC: 0x77 (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_BME280.h>

Adafruit_BME280 bme;

void setup() {
  Serial.begin(9600);
  if (!bme.begin(0x76)) { Serial.println("BME280 yok"); while (1); }
}

void loop() {
  Serial.print(bme.readTemperature()); Serial.print(" C  ");
  Serial.print(bme.readHumidity()); Serial.print(" %  ");
  Serial.print(bme.readPressure() / 100.0); Serial.println(" hPa");
  delay(1000);
}`,
    caution: [
      'Adafruit_BME280 varsayılan olarak 0x77 arar; simülatör ve çoğu breakout kartı 0x76 kullanır, bme.begin(0x76) yaz.',
      'BME280 çipi 3,3 V’tur; regülatörsüz ham modülü 5 V ile besleme.',
    ],
  },

  ds3231: {
    purpose:
      'Sıcaklık telafili yüksek doğruluklu I2C gerçek zamanlı saat (RTC) modülüdür. Pil yedeği sayesinde enerji kesilse de tarih/saati tutar, iki programlanabilir alarm ve SQW çıkışı sunar.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'SQW', connect: 'D2 (alarm/1 Hz kesme için, isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <RTClib.h>

RTC_DS3231 rtc;

void setup() {
  Serial.begin(9600);
  if (!rtc.begin()) { Serial.println("DS3231 yok"); while (1); }
}

void loop() {
  DateTime now = rtc.now();
  Serial.print(now.hour()); Serial.print(":");
  Serial.print(now.minute()); Serial.print(":");
  Serial.println(now.second());
  delay(1000);
}`,
    caution: [
      'I2C adresi sabittir (0x68); MPU6050 veya ITG3200 ile aynı hatta kullanacaksan onların AD0 pinini HIGH (0x69) yap.',
      'SQW çıkışı open-drain’dir; kesme olarak kullanırken INPUT_PULLUP etkinleştir.',
    ],
  },

  ads1115: {
    purpose:
      '4 kanallı (A0–A3), programlanabilir kazançlı (PGA) 16-bit I2C analog-dijital dönüştürücüdür. Arduino’nun 10-bit ADC’sine göre çok daha hassas ve diferansiyel gerilim ölçümü sağlar.',
    wiring: [
      { pin: 'VDD', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'A0–A3', connect: 'Ölçülecek analog sinyaller (0..VDD)' },
      { pin: 'ADDR', connect: 'GND: 0x48, VDD: 0x49, SDA: 0x4A, SCL: 0x4B' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_ADS1X15.h>

Adafruit_ADS1115 ads;

void setup() {
  Serial.begin(9600);
  ads.begin(0x48);
}

void loop() {
  int16_t raw = ads.readADC_SingleEnded(0);
  Serial.print(ads.computeVolts(raw), 4); Serial.println(" V");
  delay(500);
}`,
    caution: [
      'A0–A3 girişlerine asla VDD + 0,3 V üstü veya −0,3 V altı gerilim uygulama; VDD 3,3 V iken 5 V sinyal verilemez.',
      'Besleme pininin adı VDD’dir; ALRT pini open-drain olduğundan kullanılacaksa pull-up gerekir.',
    ],
  },

  hmc5883l: {
    purpose:
      '3 eksenli manyetik alanı ölçerek pusula yönü (heading) belirleyen GY-271 I2C manyetometre modülüdür. Robot navigasyonu ve yön takibinde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (regülatörlü kartta 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'DRDY', connect: 'Veri hazır çıkışı (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_HMC5883_U.h>

Adafruit_HMC5883_Unified mag(12345);

void setup() {
  Serial.begin(9600);
  if (!mag.begin()) { Serial.println("HMC5883L yok"); while (1); }
}

void loop() {
  sensors_event_t e;
  mag.getEvent(&e);
  float deg = atan2(e.magnetic.y, e.magnetic.x) * 180.0 / PI;
  if (deg < 0) deg += 360;
  Serial.println(deg);
  delay(300);
}`,
    caution: [
      'I2C adresi 0x1E’dir ve değiştirilemez (piyasadaki QMC5883L klonları 0x0D kullanır; bu modül gerçek 0x1E HMC5883L’dir).',
      'Motor, hoparlör ve yüksek akımlı kablolar manyetik alanı bozar; gerçek devrede bunlardan uzak yerleştir.',
    ],
  },

  adxl345: {
    purpose:
      '±2g’den ±16g’ye kadar 3 eksen doğrusal ivme ve eğim ölçen GY-291 I2C ivmeölçer modülüdür. Serbest düşme, darbe ve eğim algılamada kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (regülatörlü modülde 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'CS', connect: 'VCC (I2C modu için)' },
      { pin: 'SDO', connect: 'GND: 0x53, VCC: 0x1D (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_ADXL345_U.h>

Adafruit_ADXL345_Unified accel(12345);

void setup() {
  Serial.begin(9600);
  if (!accel.begin()) { Serial.println("ADXL345 yok"); while (1); }
}

void loop() {
  sensors_event_t e;
  accel.getEvent(&e);
  Serial.print(e.acceleration.x); Serial.print(", ");
  Serial.println(e.acceleration.z);
  delay(200);
}`,
    caution: [
      'I2C çalışması için CS pini HIGH (VCC) veya boşta olmalıdır; GND’ye çekilirse SPI moduna geçer.',
      'Varsayılan I2C adresi SDO LOW/boşken 0x53, HIGH iken 0x1D’dir.',
      'Açılışta bekleme modundadır; ham Wire kullanırken POWER_CTL (0x2D) kaydına 0x08 yazarak ölçümü başlat.',
    ],
  },

  itg3200: {
    purpose:
      '3 eksen açısal hız (°/s) ve çip sıcaklığı ölçen 16-bit I2C dijital jiroskoptur. Dönüş hızı izleme ve denge kontrol sistemlerinde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'AD0', connect: 'GND: 0x68, VCC: 0x69 (isteğe bağlı)' },
    ],
    code: `#include <Wire.h>
const byte ADDR = 0x68;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  Wire.beginTransmission(ADDR);
  Wire.write(0x16); Wire.write(0x18); // +/-2000 deg/s
  Wire.endTransmission();
}

void loop() {
  Wire.beginTransmission(ADDR);
  Wire.write(0x1D);
  Wire.endTransmission(false);
  Wire.requestFrom(ADDR, (byte)6);
  int16_t gx = (Wire.read() << 8) | Wire.read();
  Serial.println(gx / 14.375);
  delay(200);
}`,
    caution: [
      '3,3 V mantık/besleme sensörüdür; harici regülatör yoksa 5 V uygulama.',
      'Varsayılan adresi 0x68’dir; DS3231 veya MPU6050 ile çakışmaması için AD0 pinini HIGH yaparak 0x69’a alabilirsin.',
    ],
  },

  tcs34725: {
    purpose:
      'IR filtreli fotodiyotlarla nesnelerin kırmızı, yeşil, mavi (RGB) ve berrak (Clear) ışık bileşenlerini okuyan I2C renk sensörüdür. Renk sınıflandırma ve çizgi/işaret tanımada kullanılır.',
    wiring: [
      { pin: 'VIN', connect: '5V (veya 3V3 pinine 3,3 V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'LED', connect: 'Boş (açık) veya dijital pin (GND ile söner)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_TCS34725.h>

Adafruit_TCS34725 tcs(TCS34725_INTEGRATIONTIME_50MS, TCS34725_GAIN_4X);

void setup() {
  Serial.begin(9600);
  if (!tcs.begin()) { Serial.println("TCS34725 yok"); while (1); }
}

void loop() {
  uint16_t r, g, b, c;
  tcs.getRawData(&r, &g, &b, &c);
  Serial.print(r); Serial.print(","); Serial.print(g); Serial.print(","); Serial.println(b);
  delay(300);
}`,
    caution: [
      'I2C adresi 0x29’dur ve sabittir; aynı hatta birden fazla TCS34725 bağlamak için I2C çoklayıcı (TCA9548A) gerekir.',
      'Modülü VIN (5 V) veya 3V3 (3,3 V) pininden besle; ikisine aynı anda farklı kaynak bağlama.',
    ],
  },

  ms5611: {
    purpose:
      '24-bit ADC’li çok yüksek çözünürlüklü GY-63 I2C barometre ve sıcaklık sensörüdür (~10 cm irtifa çözünürlüğü). İHA, model roket ve hassas altimetrelerde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (GY-63 kartında 5V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'PS', connect: 'VCC (I2C modu)' },
      { pin: 'CSB', connect: 'GND/boş: 0x77, VCC: 0x76' },
    ],
    code: `#include <Wire.h>
#include <MS5611.h>

MS5611 ms(0x77);

void setup() {
  Serial.begin(9600);
  Wire.begin();
  ms.begin();
}

void loop() {
  ms.read();
  Serial.print(ms.getTemperature()); Serial.print(" C  ");
  Serial.print(ms.getPressure()); Serial.println(" hPa");
  delay(500);
}`,
    caution: [
      'CSB pininin mantığı BMP280’in tersidir: CSB LOW/boş iken adres 0x77, HIGH (VCC) iken 0x76’dır.',
      'Gerçek GY-63 kartında I2C seçimi için PS pini HIGH (VCC) tutulur.',
    ],
  },

  ms5837: {
    purpose:
      'Su geçirmez kılıflı, 30 bar’a (yaklaşık 300 m derinlik) kadar basınç ve sıcaklık ölçen yüksek çözünürlüklü I2C su altı sensörüdür. ROV ve su altı araçlarında derinlik ölçümü için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <MS5837.h>

MS5837 sensor;

void setup() {
  Serial.begin(9600);
  Wire.begin();
  sensor.init();
  sensor.setModel(MS5837::MS5837_30BA);
}

void loop() {
  sensor.read();
  Serial.print(sensor.pressure()); Serial.print(" mbar  ");
  Serial.print(sensor.depth()); Serial.println(" m");
  delay(500);
}`,
    caution: [
      'MS5837 çipi 3,3 V ile çalışır; 5 V Arduino’da I2C hatları için seviye dönüştürücü kullanmak gerekir.',
      'I2C adresi sabittir (0x76); aynı hatta 0x76 adresli BMP280/BME280 varsa çakışır.',
    ],
  },

  'tf-luna': {
    purpose:
      'ToF (uçuş süresi) prensibiyle 20 cm–8 m aralığında hassas mesafe ölçen tek noktalı LiDAR sensörüdür. Bu simülatörde I2C modunda (varsayılan 0x10) çalışır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'CFG', connect: 'GND (I2C modu seçimi)' },
    ],
    code: `#include <Wire.h>
#include <TFLI2C.h>

TFLI2C tfl;
int16_t dist;

void setup() {
  Serial.begin(9600);
  Wire.begin();
}

void loop() {
  if (tfl.getData(dist, 0x10)) {
    Serial.print(dist); Serial.println(" cm");
  }
  delay(100);
}`,
    caution: [
      'Besleme 5 V (en az 3,7 V) gerektirir; I2C hatları gerçek sensörde 3,3 V mantıktır.',
      'Gerçek TF-Luna’da I2C modunu etkinleştirmek için 5. pin (CFG) GND’ye bağlanmalıdır.',
      'Varsayılan I2C adresi 0x10’dur (0x08–0x77 aralığında değiştirilebilir).',
    ],
  },

  'qtr-8rc': {
    purpose:
      '8 adet IR verici-alıcı çiftten oluşan dijital çizgi izleme sensör dizisidir. Kondansatör deşarj süresi (RC zamanlaması) ölçülerek yüzeyin beyaz/siyah yansıması belirlenir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: '1–8', connect: 'D2–D9 (dijital pinler)' },
      { pin: 'LEDON', connect: 'Boş (sürekli açık) veya D10 (IR LED kontrolü)' },
    ],
    code: `#include <QTRSensors.h>

QTRSensors qtr;
uint16_t values[8];

void setup() {
  Serial.begin(9600);
  qtr.setTypeRC();
  qtr.setSensorPins((const uint8_t[]){2, 3, 4, 5, 6, 7, 8, 9}, 8);
}

void loop() {
  qtr.read(values);
  Serial.println(values[0]); // yuksek deger = siyah
  delay(100);
}`,
    caution: [
      'Analog giriş gerektirmez; herhangi bir dijital pinde çalışır, ancak okuma sırasında pin kısa süre OUTPUT→INPUT döner.',
      'LEDON pini GND’ye çekilirse IR LED’ler söner ve tüm sensörler siyah okur.',
    ],
  },

  'qtr-8a': {
    purpose:
      '8 adet IR yansıma sensörlü analog çizgi izleme dizisidir. Her sensör yüzey koyulaştıkça yükselen sürekli bir analog gerilim (0–VCC) üretir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: '1–6 (veya 1–8)', connect: 'A0–A5 (Mega/Nano’da 8 kanal A0–A7)' },
      { pin: 'LEDON', connect: 'Boş (sürekli açık) veya dijital pin' },
    ],
    code: `#include <QTRSensors.h>

QTRSensors qtr;
uint16_t values[6];

void setup() {
  Serial.begin(9600);
  qtr.setTypeAnalog();
  qtr.setSensorPins((const uint8_t[]){A0, A1, A2, A3, A4, A5}, 6);
}

void loop() {
  qtr.read(values);
  Serial.println(values[0]);
  delay(100);
}`,
    caution: [
      'Arduino Uno’da yalnızca 6 analog giriş (A0–A5) vardır; 8 sensörün tamamını okumak için Nano, Mega veya analog çoklayıcı gerekir.',
      'LEDON pini GND’ye çekilirse IR vericiler kapanır.',
    ],
  },

  hx711: {
    purpose:
      'Yük hücresinden (load cell) gelen mikrovolt düzeyindeki sinyali yükseltip 24-bit dijital veriye çeviren tartı amplifikatörüdür. Hassas terazi ve kuvvet ölçümünde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DT', connect: 'D3 (veri çıkışı)' },
      { pin: 'SCK', connect: 'D2 (saat girişi)' },
    ],
    code: `#include <HX711.h>

HX711 scale;

void setup() {
  Serial.begin(9600);
  scale.begin(3, 2); // DT=3, SCK=2
  scale.set_scale(420.0);
  scale.tare();
}

void loop() {
  if (scale.is_ready()) {
    Serial.print(scale.get_units(5), 1); Serial.println(" g");
  }
  delay(200);
}`,
    caution: [
      'DT ve SCK standart SPI veya I2C değildir; sıradan dijital pinlere bağlanır.',
      'SCK pini 60 µs’den uzun HIGH tutulursa HX711 uyku moduna geçer.',
      'Doğru gram okuması için kalibrasyon faktörünü (set_scale) parça özelliğindeki değerle eşleştir ve başlangıçta tare() çağır.',
    ],
  },

  'ir-receiver': {
    purpose:
      '38 kHz taşıyıcılı kızılötesi kumanda sinyallerini çözüp dijital darbelere (DAT) dönüştüren TSOP tipi alıcı modülüdür. IR kumanda (ir-remote) ile uzaktan kontrol sağlar.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DAT', connect: 'D2' },
    ],
    code: `#include <IRremote.hpp>

void setup() {
  Serial.begin(9600);
  IrReceiver.begin(2, ENABLE_LED_FEEDBACK);
}

void loop() {
  if (IrReceiver.decode()) {
    Serial.println(IrReceiver.decodedIRData.command, HEX);
    IrReceiver.resume();
  }
}`,
    caution: [
      'DAT çıkışı boştayken HIGH durur, sinyal geldiğinde LOW’a çekilir (aktif düşük).',
      'IRremote v4+ sürümünde her okumadan sonra mutlaka IrReceiver.resume() çağır.',
      'IRremote donanım zamanlayıcısı (Timer2) kullandığından Uno’da D3 ve D11 PWM veya tone() ile çakışabilir.',
    ],
  },

  'gas-sensor': {
    purpose:
      'LPG, metan, duman ve yanıcı gaz yoğunluğunu (ppm) algılayan MQ-2 sensör modülüdür. AOUT sürekli analog değer, DOUT ise eşik aşıldığında dijital alarm çıkışı verir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AOUT', connect: 'A0' },
      { pin: 'DOUT', connect: 'D2 (isteğe bağlı, gazda LOW)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int val = analogRead(A0);
  bool alarm = digitalRead(2) == LOW;
  Serial.print("AOUT="); Serial.print(val);
  Serial.print(" ALARM="); Serial.println(alarm);
  delay(300);
}`,
    caution: [
      'Modüldeki ısıtıcı eleman 5 V’ta ~150 mA çeker; gerçek devrede doğru ölçüm için birkaç dakika ısınma gerekir.',
      'Gaz seviyesi trimpot eşiğini aştığında LM393 karşılaştırıcı DOUT pinini LOW’a çeker.',
      'Pin adları AOUT ve DOUT’tur (AO/DO değil).',
    ],
  },

  'soil-moisture': {
    purpose:
      'Toprağın iletkenliği üzerinden nem oranını ölçen problu sensör modülüdür. Otomatik sulama sistemlerinde AO ile yüzde okuması, DO ile kuru/nemli eşik kontrolü yapılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (isteğe bağlı)' },
    ],
    code: `void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // kuru ~1000, islak ~300
  int nem = constrain(map(raw, 1000, 300, 0, 100), 0, 100);
  Serial.print("Nem: %"); Serial.println(nem);
  delay(500);
}`,
    caution: [
      'Dirençsel prob kuru toprakta yüksek (~1000), ıslak toprakta düşük (~300) analog değer verir.',
      'Gerçek devrede elektroliz/korozyonu önlemek için VCC’yi yalnızca ölçüm anında bir dijital pinden beslemek önerilir.',
    ],
  },

  'rain-sensor': {
    purpose:
      'Üzerine düşen su damlalarıyla direnci azalan yağmur algılama plakası ve LM393 karşılaştırıcı kartıdır. Yağmur alarmı, akıllı pencere veya tente otomasyonunda kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AO', connect: 'A0' },
      { pin: 'DO', connect: 'D2 (ıslakken LOW)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0); // kuru ~1000, islak ~290
  bool yagmur = digitalRead(2) == LOW;
  Serial.print("AO="); Serial.print(raw);
  Serial.print(" Yagmur="); Serial.println(yagmur);
  delay(300);
}`,
    caution: [
      'Plaka kuruyken AO yüksek (~0,98 VCC), ıslandıkça düşer (~0,28 VCC); DO ise yağmur algılandığında LOW olur.',
      'Dış ortamda sürekli besleme plaka izlerini oksitler; aralıklı ölçüm ömrü uzatır.',
    ],
  },

  'sound-sensor': {
    purpose:
      'Elektret mikrofon ve LM393 karşılaştırıcı içeren KY-038 tipi ses seviyesi modülüdür. Alkışla lamba yakma veya ortam gürültüsü algılamada kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'AOUT', connect: 'A0' },
      { pin: 'DOUT', connect: 'D2 (eşik üstünde HIGH)' },
    ],
    code: `void setup() {
  pinMode(2, INPUT);
  Serial.begin(9600);
}

void loop() {
  int lvl = analogRead(A0);
  bool sesVar = digitalRead(2) == HIGH;
  Serial.print("AOUT="); Serial.print(lvl);
  Serial.print(" DOUT="); Serial.println(sesVar);
  delay(100);
}`,
    caution: [
      'Bu modül ses dalgasını kaydetmez, ses şiddeti zarfını/eşiğini bildirir.',
      'Ses seviyesi eşiği geçtiğinde DOUT HIGH olur; pin adları AOUT ve DOUT’tur.',
    ],
  },

  mfrc522: {
    purpose:
      '13,56 MHz MIFARE RFID kart ve etiketlerinin UID’sini okuyan ve blok verisi yazabilen SPI okuyucu modülüdür. Kartlı geçiş ve yoklama sistemlerinde kullanılır.',
    wiring: [
      { pin: '3.3V', connect: '3.3V (kesinlikle 5V değil)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'D10 (SPI SS/CS)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
      { pin: 'RST', connect: 'D9' },
    ],
    code: `#include <SPI.h>
#include <MFRC522.h>

MFRC522 rfid(10, 9); // SS=10, RST=9

void setup() {
  Serial.begin(9600);
  SPI.begin();
  rfid.PCD_Init();
}

void loop() {
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  for (byte i = 0; i < rfid.uid.size; i++) {
    Serial.print(rfid.uid.uidByte[i], HEX); Serial.print(" ");
  }
  Serial.println();
  rfid.PICC_HaltA();
}`,
    caution: [
      'Besleme pini 3.3V’tur (en fazla 3,6 V); 5V’a bağlanırsa gerçek modül yanar.',
      'Modül üzerindeki SDA pini I2C değil, SPI çip seçimi (SS/CS) pinidir.',
      'Test etmek için devreye bir RFID kartı (rfid-card) ekleyip karta tıklayarak okuyucuya yaklaştır.',
    ],
  },

  'rfid-card': {
    purpose:
      'MFRC522 okuyucu ile temassız haberleşen 13,56 MHz MIFARE Classic 1K akıllı karttır. Kablo bağlantısı yoktur; tıklanarak veya özellik panelinden okuyucuya yaklaştırılır.',
    wiring: [],
    code: `// RFID kartin pini yoktur; MFRC522 okuyucu koduyla okunur.
// Kart ozelliklerinden 4 baytlik hex UID (orn. DEADBEEF) belirlenebilir.
void setup() {}
void loop() {}`,
    caution: [
      'Okunabilmesi için devrede beslenmiş ve anteni açık bir MFRC522 okuyucu bulunmalıdır.',
      'Aynı anda birden fazla kart okuyucuya yaklaştırılırsa çarpışma (collision) oluşabilir.',
    ],
  },

  neo6m: {
    purpose:
      'Uydu sinyallerinden enlem, boylam, irtifa, hız ve UTC zaman bilgisini 9600 baud UART üzerinden NMEA cümleleriyle (GPGGA, GPRMC) gönderen GPS modülüdür.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TX', connect: 'D4 (Arduino SoftwareSerial RX)' },
      { pin: 'RX', connect: 'D3 (Arduino SoftwareSerial TX, isteğe bağlı)' },
    ],
    code: `#include <SoftwareSerial.h>
#include <TinyGPSPlus.h>

SoftwareSerial gpsSerial(4, 3); // RX=4, TX=3
TinyGPSPlus gps;

void setup() {
  Serial.begin(9600);
  gpsSerial.begin(9600);
}

void loop() {
  while (gpsSerial.available()) gps.encode(gpsSerial.read());
  if (gps.location.isUpdated()) {
    Serial.print(gps.location.lat(), 5); Serial.print(", ");
    Serial.println(gps.location.lng(), 5);
  }
}`,
    caution: [
      'UART çapraz bağlanır: modülün TX pini Arduino’nun RX pinine, modülün RX pini Arduino’nun TX pinine gider.',
      'Modülün veri pinleri 3,3 V mantık seviyesindedir; 5 V Arduino’dan RX’e veri gönderilecekse 1 kΩ + 2 kΩ gerilim bölücü kullan.',
      'Varsayılan haberleşme hızı 9600 baud’dur.',
    ],
  },

  'sd-card': {
    purpose:
      'SPI üzerinden FAT16/FAT32 dosya sistemine veri okuyup yazabilen microSD kart modülüdür. Sensör verilerini kalıcı olarak kaydetmek (datalogger) için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CS', connect: 'D10 (veya D4)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
    ],
    code: `#include <SPI.h>
#include <SD.h>

void setup() {
  Serial.begin(9600);
  if (!SD.begin(10)) { Serial.println("SD baslatilamadi"); return; }
  File f = SD.open("LOG.TXT", FILE_WRITE);
  if (f) { f.println("Merhaba SD"); f.close(); }
}

void loop() {}`,
    caution: [
      'Dosya adları klasik FAT 8.3 biçiminde (en çok 8 karakter ad + 3 karakter uzantı) olmalıdır.',
      'Yazma sonrası f.close() veya f.flush() çağırmadan veri dosyaya işlenmez.',
      'Uno’da SD kütüphanesi ~512 bayt tampon RAM kullanır; başka ağır kütüphanelerle birlikte SRAM kullanımını kontrol et.',
    ],
  },

  // --- Çıkış ---
  servo: {
    purpose:
      '0° ile 180° arasında hassas açı kontrolü yapan SG90 hobi servo motorudur. 50 Hz (20 ms periyot) kontrol sinyalindeki 544–2400 µs darbe genişliğine göre konumlanır.',
    wiring: [
      { pin: 'V+', connect: '5V (birden fazla servo için harici 5 V kaynak)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'PWM', connect: 'D9' },
    ],
    code: `#include <Servo.h>

Servo s;

void setup() {
  s.attach(9);
}

void loop() {
  s.write(0);   delay(1000);
  s.write(90);  delay(1000);
  s.write(180); delay(1000);
}`,
    caution: [
      'analogWrite() 490/980 Hz PWM üretir ve servoyu doğru sürmez; mutlaka Servo.h kütüphanesini kullan.',
      'Yük altında 500 mA’i aşabilir; birden fazla servoyu harici 5–6 V bataryadan besle ve GND’leri birleştir.',
      'Uno’da Servo kütüphanesi Timer1’i kullandığı için D9 ve D10’da analogWrite() devre dışı kalır.',
    ],
  },

  buzzer: {
    purpose:
      'Uygulanan kare dalga frekansına göre ses üreten pasif piezo buzzer’dır. Alarm, tuş sesi ve basit melodiler çalmak için tone() fonksiyonuyla sürülür.',
    wiring: [
      { pin: '1', connect: 'D8 (tercihen 100 Ω seri dirençle)' },
      { pin: '2', connect: 'GND' },
    ],
    code: `const int BUZ = 8;

void setup() {}

void loop() {
  tone(BUZ, 440, 300); // La notasi (440 Hz)
  delay(500);
  tone(BUZ, 523, 300); // Do notasi (523 Hz)
  delay(500);
}`,
    caution: [
      'Pasif buzzer’a yalnızca digitalWrite(HIGH) vermek sürekli ses çıkarmaz; tone(pin, frekans) ile kare dalga üret.',
      'Uno’da tone() Timer2’yi kullanır; D3 ve D11’de analogWrite() ile çakışır.',
    ],
  },

  mcp4725: {
    purpose:
      'I2C üzerinden 0–4095 arası 12-bit sayısal değeri gerçek analog gerilime (0–VCC) dönüştüren DAC modülüdür. Dalga formu üretimi ve hassas analog kontrol için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
      { pin: 'VOUT', connect: 'Analog çıkış (ölçüm veya sürülecek devre)' },
      { pin: 'A0', connect: 'GND/boş: taban adres (0x62), VCC: +1 (0x63)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_MCP4725.h>

Adafruit_MCP4725 dac;

void setup() {
  dac.begin(0x62);
}

void loop() {
  dac.setVoltage(2048, false); // ~2.5 V (VCC=5V)
  delay(1000);
  dac.setVoltage(4095, false); // ~5.0 V
  delay(1000);
}`,
    caution: [
      'Çıkış gerilimi VOUT = VCC × (kod / 4096) formülüne göre besleme gerilimini aşamaz.',
      'VOUT pini düşük akımlı (maks. ~25 mA) sinyal çıkışıdır; motor veya güçlü yükü doğrudan sürmez.',
      'EEPROM’a sürekli yazma (ikinci parametre true) gerçek çipin yazma ömrünü tüketir; normalde false kullan.',
    ],
  },

  ax12a: {
    purpose:
      'Dynamixel Protokol 1.0 kullanan akıllı seri robot servosudur. 0–300° (0–1023) konum, hız ve tork kontrolü sunar; sıcaklık ve yük geri bildirimi okunabilir.',
    wiring: [
      { pin: 'VCC', connect: 'Harici 9–12 V batarya (+)' },
      { pin: 'GND', connect: 'Batarya (−) ve Arduino GND (ortak)' },
      { pin: 'TX', connect: 'Arduino TX (örn. Mega TX1 D18)' },
      { pin: 'RX', connect: 'Arduino RX (örn. Mega RX1 D19)' },
    ],
    code: `// ID=1 servoyu 512 (150 deg) konumuna goturen Protokol 1.0 WRITE paketi
void moveAx12(byte id, int pos) {
  byte lo = pos & 0xFF, hi = (pos >> 8) & 0xFF;
  byte len = 5, inst = 3, addr = 30; // Goal Position
  byte chk = ~(id + len + inst + addr + lo + hi);
  byte pkt[] = {0xFF, 0xFF, id, len, inst, addr, lo, hi, chk};
  Serial.write(pkt, sizeof(pkt));
}

void setup() {
  Serial.begin(1000000); // varsayilan 1 Mbps
  moveAx12(1, 512);
}

void loop() {}`,
    caution: [
      'Besleme en az 7 V, nominal 9–12 V harici kaynak olmalıdır; Arduino 5V piniyle çalışmaz.',
      'Varsayılan baud hızı 1.000.000 bps (1 Mbps)’tir; SoftwareSerial bu hızı desteklemez, donanım UART kullan.',
      'Aynı hatta birden fazla servo bağlanacaksa her birine farklı Servo ID (0–253) ver.',
    ],
  },

  'motor-shield': {
    purpose:
      'İki L293D H-köprüsü ve bir 74HC595 kaydırmalı kaydediciyle 4 adede kadar DC motoru (M1–M4) veya 2 step motoru sürebilen Adafruit v1 tipi motor kalkanıdır.',
    wiring: [
      { pin: 'VIN / GND', connect: 'Harici 5–12 V motor bataryası (+ / −) ve ortak GND' },
      { pin: 'DIR_LATCH / DIR_CLK / DIR_SER / DIR_EN', connect: 'D12 / D4 / D8 / D7' },
      { pin: 'PWM1 / PWM2 / PWM3 / PWM4', connect: 'D11 / D3 / D5 / D6' },
      { pin: 'M1A–M4B', connect: 'DC motorların M+ ve M- uçları' },
    ],
    code: `#include <AFMotor.h>

AF_DCMotor motor1(1);

void setup() {
  motor1.setSpeed(180); // 0..255
}

void loop() {
  motor1.run(FORWARD);  delay(1500);
  motor1.run(RELEASE);  delay(500);
  motor1.run(BACKWARD); delay(1500);
}`,
    caution: [
      'Motor beslemesi (VIN) en az 5 V harici kaynak olmalıdır ve GND mutlaka Arduino GND ile birleştirilmelidir.',
      'L293D kanal başına ~600 mA sürekli akım verir ve ~1,5–2 V gerilim düşürür.',
      'D3–D8, D11 ve D12 pinleri kalkan tarafından kullanılır; bu pinleri başka sensörle çakıştırma.',
    ],
  },

  'relay-module': {
    purpose:
      'Düşük güçlü mikrodenetleyici piniyle yüksek akımlı veya ayrı beslemeli yükleri anahtarlayan elektromanyetik röle modülüdür. COM–NO ve COM–NC kontakları sunar.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'IN', connect: 'D7' },
      { pin: 'COM / NO / NC', connect: 'Anahtarlanacak yük devresi (ortak / normalde açık / kapalı)' },
    ],
    code: `const int RELAY = 7;

void setup() {
  pinMode(RELAY, OUTPUT);
}

void loop() {
  digitalWrite(RELAY, HIGH); // HIGH tetikli modda ceker
  delay(1000);
  digitalWrite(RELAY, LOW);
  delay(1000);
}`,
    caution: [
      'Parça özelliklerindeki “Tetikleme” ayarına dikkat et: optokuplörlü LOW tetikli modda röle LOW ile çeker, HIGH ile bırakır.',
      '5 V röle bobini ~70 mA çeker; çoklu röle kartlarını ayrı 5 V kaynaktan besle.',
      'Kontak (COM/NO/NC) tarafı bobin tarafından izoledir; yüksek gerilimle çalışırken güvenlik kurallarına uy.',
    ],
  },

  '7segment': {
    purpose:
      'Sayısal değerleri göstermek için A–G ve DP segment LED’lerinden oluşan 1, 2 veya 4 haneli göstergedir. Çok haneli modeller zaman paylaşımlı (multiplexing) sürülür.',
    wiring: [
      { pin: 'A–G, DP', connect: 'Her biri ayrı 220 Ω direnç üzerinden dijital pinlere (örn. D2–D9)' },
      { pin: 'COM.1 / COM.2 (1 hane)', connect: 'Ortak katot ise GND, ortak anot ise 5V' },
      { pin: 'DIG1–DIG4 (2/4 hane)', connect: 'Hane seçim pinleri (katot: LOW aktif, anot: HIGH aktif)' },
    ],
    code: `// 1 haneli ortak katot 7-segmentte "3" rakami (A..G -> D2..D8)
const byte DIG3[7] = {1, 1, 1, 1, 0, 0, 1};

void setup() {
  for (int i = 0; i < 7; i++) {
    pinMode(2 + i, OUTPUT);
    digitalWrite(2 + i, DIG3[i]);
  }
}

void loop() {}`,
    caution: [
      'Ortak uca tek direnç değil, A–G ve DP segmentlerinin her birine ayrı 220 Ω direnç koy; aksi hâlde yanan segment sayısına göre parlaklık değişir.',
      'Ortak anot seçiliyse segmentler LOW ile yanar, ortak uç 5V’a gider.',
      'Çok haneli ekranda 8 segment aynı anda yanarsa DIG pini 40 mA sınırını aşabilir; gerçek devrede transistör (NPN/PNP) ile sür.',
    ],
  },

  'stepper-28byj': {
    purpose:
      '1:64 dişli kutulu, ULN2003 sürücü kartlı 5 V unipolar step motordur. Tam turu yaklaşık 2048 tam adım (4096 yarım adım) ile hassas ve yavaş konumlandırma sağlar.',
    wiring: [
      { pin: '+', connect: '5V (tercihen harici 5 V kaynak)' },
      { pin: '-', connect: 'GND (ortak toprak)' },
      { pin: 'IN1 / IN2 / IN3 / IN4', connect: 'D8 / D9 / D10 / D11' },
    ],
    code: `#include <Stepper.h>

// 28BYJ-48 icin pin sirasi IN1-IN3-IN2-IN4 olmalidir
Stepper stp(2048, 8, 10, 9, 11);

void setup() {
  stp.setSpeed(10); // RPM (maks ~15 RPM)
}

void loop() {
  stp.step(512);  // 90 derece
  delay(1000);
  stp.step(-512);
  delay(1000);
}`,
    caution: [
      'Stepper kütüphanesinde faz sırası için pinleri (8, 10, 9, 11) yani IN1–IN3–IN2–IN4 düzeninde ver; sırayı karıştırırsan motor titrer ama dönmez.',
      '~15 RPM üstündeki hızlarda rotor adım kaçırır.',
      '5 V bobin akımı ~250 mA’i bulabilir; USB portundan birden fazla motor sürme.',
    ],
  },

  a4988: {
    purpose:
      'NEMA17 gibi bipolar step motorları yalnızca STEP ve DIR pinleriyle süren, 1/16’ya kadar mikro adım (microstepping) destekli akım kontrollü sürücü kartıdır.',
    wiring: [
      { pin: 'VMOT / GND.1', connect: 'Harici 8–35 V batarya (+ / −) ve 100 µF kondansatör' },
      { pin: 'VDD / GND.2', connect: '5V / GND (ortak toprak)' },
      { pin: 'STEP / DIR', connect: 'D3 / D2' },
      { pin: 'RESET', connect: 'SLEEP pinine köprüle (ikisi de HIGH olmalı)' },
      { pin: 'EN', connect: 'Boş/GND (etkin); HIGH yapılırsa motor serbest kalır' },
    ],
    code: `const int DIR = 2, STEP = 3;

void setup() {
  pinMode(DIR, OUTPUT);
  pinMode(STEP, OUTPUT);
  digitalWrite(DIR, HIGH);
}

void loop() {
  digitalWrite(STEP, HIGH);
  delayMicroseconds(5); // en az 1 us
  digitalWrite(STEP, LOW);
  delayMicroseconds(1500);
}`,
    caution: [
      'RESET pinini mutlaka SLEEP pinine (veya HIGH’a) bağla; aksi hâlde sürücü sıfırlanmış hâlde kalır ve motor dönmez.',
      'VMOT en az 8 V harici kaynak ister; gerçek donanımda VMOT–GND.1 arasına 100 µF kondansatör koy ve enerji varken motor kablolarını sökme.',
      'STEP darbesi en az 1 µs HIGH kalmalıdır; MS1/MS2/MS3 pinleriyle 1/2, 1/4, 1/8, 1/16 mikro adım seçilir.',
    ],
  },

  l298n: {
    purpose:
      'İki adet DC motoru (veya bir bipolar step motoru) ileri, geri ve PWM hız kontrollü sürebilen çift H-köprü motor sürücü modülüdür.',
    wiring: [
      { pin: '12V / GND', connect: 'Harici 7–12 V batarya (+ / −) ve Arduino GND' },
      { pin: '5V', connect: '12V < 7 V ise Arduino 5V (7 V+ ise dahili regülatör aktif)' },
      { pin: 'ENA / IN1 / IN2', connect: 'D5 (PWM) / D8 / D9 (A kanalı)' },
      { pin: 'OUT1 / OUT2', connect: 'DC motor M+ / M-' },
    ],
    code: `const int ENA = 5, IN1 = 8, IN2 = 9;

void setup() {
  pinMode(ENA, OUTPUT); pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT);
}

void loop() {
  digitalWrite(IN1, HIGH); digitalWrite(IN2, LOW);
  analogWrite(ENA, 180); // ileri hiz
  delay(1500);
  analogWrite(ENA, 0);   // dur
  delay(500);
}`,
    caution: [
      'ENA/ENB hız kontrolü için parça özelliklerindeki “ENA/ENB jumper takılı” kutusunu kapat; jumper takılıyken PWM etkisiz kalır.',
      'L298N üzerinde yaklaşık 2 V gerilim düşümü olur; 6 V motor için 7–9 V besleme uygundur.',
      '12V ve Arduino GND mutlaka ortak bağlanmalıdır.',
    ],
  },

  'dc-motor': {
    purpose:
      'Uçlarına uygulanan DC gerilimin yönüne göre ileri/geri, büyüklüğüne göre hızlanıp yavaşlayan 6 V hobi DC motorudur. Robot tekerlekleri ve fan mekanizmalarında kullanılır.',
    wiring: [
      { pin: 'M+', connect: 'Motor sürücü çıkışı (L298N OUT1 veya kalkan M1A)' },
      { pin: 'M-', connect: 'Motor sürücü çıkışı (L298N OUT2 veya kalkan M1B)' },
    ],
    code: `// DC motor dogrudan Arduino pinine baglanmaz; L298N / MOSFET ile surulur.
const int IN1 = 8, IN2 = 9, ENA = 5;

void setup() {
  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); pinMode(ENA, OUTPUT);
}

void loop() {
  digitalWrite(IN1, HIGH); digitalWrite(IN2, LOW);
  analogWrite(ENA, 150);
}`,
    caution: [
      'Asla doğrudan Arduino dijital pinine bağlama; başlangıç (kalkış) akımı pini yakar ve ters EMF karta zarar verir.',
      'Nominal gerilimi 6 V’tur; sürekli 9 V üzeri gerilim motoru aşırı ısıtır, gerekiyorsa PWM ile düşür.',
      'Yön değiştirmek için M+ ve M- kutuplarını H-köprü (L298N / L293D) üzerinden tersle.',
    ],
  },

  // --- Ekranlar ---
  ssd1306: {
    purpose:
      '128×64 piksel çözünürlüklü tek renkli (monokrom) I2C OLED grafik ekrandır. Yüksek kontrastıyla metin, ikon ve grafik çizimi için çok yaygın kullanılır.',
    wiring: [
      { pin: 'VIN (veya 3V3)', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'A4 (I2C SDA)' },
      { pin: 'CLK', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 oled(128, 64, &Wire, -1);

void setup() {
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  oled.clearDisplay();
  oled.setTextSize(2);
  oled.setTextColor(SSD1306_WHITE);
  oled.setCursor(0, 10);
  oled.println("Merhaba!");
  oled.display();
}

void loop() {}`,
    caution: [
      'Bu modülde I2C pinlerinin adı DATA (SDA) ve CLK (SCL)’dir; DC, RST ve CS pinleri I2C’de boş bırakılır.',
      'Varsayılan I2C adresi 0x3C’dir (özelliklerden 0x3D seçilebilir); çizimler oled.display() çağrılmadan ekranda görünmez.',
      'Adafruit_SSD1306 Uno’da 1024 bayt (SRAM’in yarısı) ekran tamponu ayırır; büyük dizilerle bellek taşmasına dikkat et.',
    ],
  },

  max7219: {
    purpose:
      '8×8 kırmızı LED matrisini SPI benzeri 3 pinle (DIN, CLK, CS) süren sürücü modülüdür. DOUT ucu üzerinden 4 modüle kadar zincirlenip kayan yazı yapılabilir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DIN', connect: 'D11 (MOSI)' },
      { pin: 'CLK', connect: 'D13 (SCK)' },
      { pin: 'CS', connect: 'D10' },
      { pin: 'DOUT', connect: 'Sonraki modülün DIN pini (isteğe bağlı)' },
    ],
    code: `#include <LedControl.h>

LedControl lc(11, 13, 10, 1); // DIN=11, CLK=13, CS=10, 1 modul

void setup() {
  lc.shutdown(0, false);
  lc.setIntensity(0, 6);
  lc.clearDisplay(0);
  lc.setRow(0, 2, B00100100); // iki goz
  lc.setRow(0, 5, B01000010);
  lc.setRow(0, 6, B00111100); // gulumseme
}

void loop() {}`,
    caution: [
      'Açılışta shutdown modundadır; görüntü almak için mutlaka lc.shutdown(0, false) çağır.',
      'Birden fazla modül zincirlerken tüm LED’ler yanarsa akım artar; parlaklığı (0–15) orta seviyede tut veya harici 5 V kullan.',
    ],
  },

  tm1637: {
    purpose:
      'İki kontrol piniyle (CLK, DIO) sürülen 4 haneli 7-segment saat/sayaç ekranıdır. Dahili sürücü çipi sayesinde Arduino pinlerinden tasarruf sağlar ve ortada iki nokta (:) içerir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CLK', connect: 'D2' },
      { pin: 'DIO', connect: 'D3' },
    ],
    code: `#include <TM1637Display.h>

TM1637Display disp(2, 3); // CLK=2, DIO=3

void setup() {
  disp.setBrightness(5); // 0..7
}

void loop() {
  disp.showNumberDecEx(1234, 0b01000000, true); // 12:34
  delay(1000);
}`,
    caution: [
      'TM1637 protokolü I2C’ye benzer ama standart I2C değildir; I2C hattıyla (A4/A5) paylaşma, ayrı iki dijital pin kullan.',
      'setBrightness() çağrılmadan veya ekran açılmadan rakamlar görünmeyebilir.',
    ],
  },

  ili9341: {
    purpose:
      '240×320 piksel, 16-bit renkli (RGB565) 2,8 inç SPI TFT LCD ekrandır. Zengin grafik arayüzler, göstergeler ve renkli çizimler için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CS', connect: 'D10' },
      { pin: 'RST', connect: 'D8 (veya 3.3V)' },
      { pin: 'D/C', connect: 'D9' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MISO', connect: 'D12 (isteğe bağlı)' },
      { pin: 'LED', connect: '3.3V veya 5V (arka ışık)' },
    ],
    code: `#include <SPI.h>
#include <Adafruit_GFX.h>
#include <Adafruit_ILI9341.h>

Adafruit_ILI9341 tft(10, 9, 8); // CS=10, DC=9, RST=8

void setup() {
  tft.begin();
  tft.fillScreen(ILI9341_BLACK);
  tft.setTextColor(ILI9341_YELLOW);
  tft.setTextSize(3);
  tft.setCursor(20, 40);
  tft.println("TFT Hazir");
}

void loop() {}`,
    caution: [
      'LED pini beslemeye (3.3V/5V) bağlanmazsa ekran arka ışığı yanmaz ve çizimler çok karanlık kalır.',
      'Gerçek ILI9341 mantık pinleri 3,3 V’tur; 5 V Uno ile çalışırken seviye dönüştürücü kullan.',
      'Tüm ekranı her döngüde fillScreen() ile silmek yavaştır; yalnızca değişen alanı güncelle.',
    ],
  },

  lcd1602: {
    purpose:
      '2 satır × 16 karakter gösterebilen klasik HD44780 paralel karakter LCD ekranıdır. 4-bit modda (RS, E, D4–D7) 6 dijital pinle sürülür.',
    wiring: [
      { pin: 'VSS / K', connect: 'GND' },
      { pin: 'VDD', connect: '5V' },
      { pin: 'V0', connect: '10 kΩ potansiyometre SIG (veya kontrast için GND)' },
      { pin: 'RW', connect: 'GND (yalnızca yazma modu)' },
      { pin: 'A', connect: '220 Ω direnç → 5V (arka ışık)' },
      { pin: 'RS / E', connect: 'D12 / D11' },
      { pin: 'D4 / D5 / D6 / D7', connect: 'D5 / D4 / D3 / D2' },
    ],
    code: `#include <LiquidCrystal.h>

LiquidCrystal lcd(12, 11, 5, 4, 3, 2);

void setup() {
  lcd.begin(16, 2);
  lcd.print("Merhaba Dunya!");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print(millis() / 1000);
  delay(200);
}`,
    caution: [
      'V0 kontrast pini boş bırakılırsa karakterler görünmez; 10 kΩ potansiyometre veya GND (0–1,5 V) bağla.',
      'A (arka ışık anot) ucuna mutlaka ~220 Ω seri direnç koy; doğrudan 5V’a bağlamak arka ışık LED’ini aşırı akıma sokar.',
      'RW pinini GND’ye bağla ve loop içinde her seferinde lcd.clear() çağırmak yerine setCursor() ile üzerine yaz.',
    ],
  },

  'lcd1602-i2c': {
    purpose:
      'PCF8574 I2C dönüştürücü kartlı 16×2 karakter LCD ekranıdır. Yalnızca 2 veri pini (SDA, SCL) kullanarak kablo karmaşasını büyük ölçüde azaltır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Merhaba I2C!");
}

void loop() {}`,
    caution: [
      'I2C adresi PCF8574T için 0x27, PCF8574AT için 0x3F’tir; koddaki adres parça özellikleriyle eşleşmelidir.',
      '5 V besleme gerektirir; 3,3 V’ta kontrast çok zayıf kalır.',
      'Ekranın yanması için lcd.backlight() çağrısını unutma.',
    ],
  },

  'lcd2004-i2c': {
    purpose:
      'PCF8574 I2C arayüzlü 4 satır × 20 karakter (80 karakter) geniş ekranlı LCD modülüdür. Aynı anda birden fazla sensör verisi ve menü satırı göstermek için idealdir.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SDA', connect: 'A4 (I2C SDA)' },
      { pin: 'SCL', connect: 'A5 (I2C SCL)' },
    ],
    code: `#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 20, 4);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0); lcd.print("Satir 1: Sicaklik");
  lcd.setCursor(0, 2); lcd.print("Satir 3: Basinc");
}

void loop() {}`,
    caution: [
      'Kurucuda boyutları (0x27, 20, 4) olarak ver; yanlış boyut 3. ve 4. satırların kaymasına yol açar.',
      '5 V besleme ister ve I2C adresi 0x27 veya 0x3F olabilir.',
      'Titreşimi önlemek için döngüde lcd.clear() yerine setCursor() ile boşluk ekleyerek üzerine yaz.',
    ],
  },

  // --- Kablosuz ---
  nrf24l01: {
    purpose:
      '2,4 GHz bandında SPI üzerinden paket tabanlı (en çok 32 bayt) çift yönlü haberleşme yapan düşük maliyetli radyo alıcı-verici modülüdür. İki Arduino arası kablosuz kontrol için kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '3.3V (kesinlikle 5V değil)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'CE', connect: 'D9' },
      { pin: 'CSN', connect: 'D10' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
    ],
    code: `#include <SPI.h>
#include <RF24.h>

RF24 radio(9, 10); // CE=9, CSN=10
const byte addr[6] = "00001";

void setup() {
  radio.begin();
  radio.openWritingPipe(addr);
  radio.stopListening();
}

void loop() {
  const char msg[] = "Merhaba";
  radio.write(&msg, sizeof(msg));
  delay(1000);
}`,
    caution: [
      'VCC kesinlikle 3,3 V olmalıdır (en fazla 3,6 V); 5 V modülü yakar. Sinyal pinleri ise 5 V mantığa dayanır.',
      'Gerçek devrede kararlı iletim için modülün VCC–GND pinlerine doğrudan 10 µF kondansatör lehimle.',
      'Alıcı ve vericide aynı kanal, veri hızı ve 5 baytlık boru (pipe) adresini kullan.',
    ],
  },

  hc05: {
    purpose:
      'Hem Master hem Slave olabilen klasik Bluetooth (SPP) seri köprü modülüdür. Telefonla (bt-phone) veya ikinci bir HC-05/HC-06 ile kablosuz UART haberleşmesi kurar.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: '1 kΩ + 2 kΩ bölücüyle D11 (SoftwareSerial TX)' },
      { pin: 'EN', connect: 'Boş (veri modu) veya 3.3V (AT komut modu)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
}

void loop() {
  if (bt.available()) Serial.write(bt.read());
  if (Serial.available()) bt.write(Serial.read());
}`,
    caution: [
      'RXD pini 3,3 V mantıktır; 5 V Arduino TX’inden RXD’ye 1 kΩ + 2 kΩ gerilim bölücü (TX→1k→RXD→2k→GND) bağla.',
      'Açılışta EN pini HIGH tutulursa modül 38400 baud’da AT komut moduna girer; normal veri hızı varsayılan 9600 baud’dur.',
      'UART hatlarını çapraz bağla: modül TXD → kart RX, modül RXD ← kart TX.',
    ],
  },

  hc06: {
    purpose:
      'Yalnızca Slave olarak çalışan klasik Bluetooth (SPP) seri modülüdür. Sanal telefon (bt-phone) veya Master HC-05 bağlandığında şeffaf seri port gibi veri aktarır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: '1 kΩ + 2 kΩ bölücüyle D11 (SoftwareSerial TX)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial bt(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  bt.begin(9600);
}

void loop() {
  if (bt.available()) {
    char c = bt.read();
    Serial.write(c);
    bt.println("Alindi");
  }
}`,
    caution: [
      'RXD girişi 3,3 V mantıktır; 5 V Arduino TX hattını 1 kΩ + 2 kΩ gerilim bölücüyle düşür.',
      'HC-06 yalnızca bağlantı yokken AT komutlarını (satır sonu olmadan, örn. AT+NAME...) kabul eder.',
      'Master rolü desteklemez; iki HC-06 birbirine doğrudan bağlanamaz.',
    ],
  },

  'bt-phone': {
    purpose:
      'HC-05, HC-06 veya klasik Bluetooth (BluetoothSerial) çalışan ESP32 ile eşleşip metin gönderip alabilen sanal Bluetooth terminal telefonudur. Kablo bağlantısı yoktur.',
    wiring: [],
    code: `// Sanal telefonun pini yoktur; HC-05/HC-06 veya ESP32 BluetoothSerial ile konusur.
// Ornek: HC-06'dan gelen mesaji geri yansitma (SoftwareSerial)
#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);
void setup() { bt.begin(9600); }
void loop() { if (bt.available()) bt.write(bt.read()); }`,
    caution: [
      'Klasik Bluetooth (SPP) kullanır; BLE için “Sanal telefon (BLE)” (ble-phone) parçasını seç.',
      'Ek mesafe ayarı ~10 m üzerine çıkarılırsa bağlantı menzil dışına düşebilir.',
    ],
  },

  'ble-phone': {
    purpose:
      'ESP32 ve ESP32-C3 üzerindeki Bluetooth Low Energy (BLE) GATT sunucularına bağlanıp karakteristik okuma, yazma ve bildirim (notify) izleme yapan sanal telefondur. Kablo bağlantısı yoktur.',
    wiring: [],
    code: `// ESP32 / ESP32-C3 icin minimal BLE sunucu ornegi (Arduino BLE)
#include <BLEDevice.h>
#include <BLEServer.h>

void setup() {
  BLEDevice::init("SimBLE");
  BLEServer *srv = BLEDevice::createServer();
  BLEService *svc = srv->createService("180F");
  BLECharacteristic *ch = svc->createCharacteristic(
    "2A19", BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE
  );
  ch->setValue("95");
  svc->start();
  BLEDevice::getAdvertising()->start();
}

void loop() {}`,
    caution: [
      'Yalnızca BLE destekli kartlarla (ESP32, ESP32-C3) çalışır; Arduino Uno veya HC-05/HC-06 ile bağlanmaz.',
      'Özellik panelindeki “Aranacak cihaz adı” boş bırakılırsa en yakın reklam yapan BLE cihazına bağlanır.',
    ],
  },

  sx1276: {
    purpose:
      'Uzun menzilli, düşük güç tüketimli LoRa (Ra-02) SPI radyo alıcı-verici modülüdür. Kilometrelerce mesafeden sensör verisi göndermek için kullanılır.',
    wiring: [
      { pin: '3.3V', connect: '3.3V (kesinlikle 5V değil)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'NSS', connect: 'D10 (seviye dönüştürücülü)' },
      { pin: 'SCK', connect: 'D13' },
      { pin: 'MOSI', connect: 'D11' },
      { pin: 'MISO', connect: 'D12' },
      { pin: 'RST', connect: 'D9' },
      { pin: 'DIO0', connect: 'D2 (paket kesmesi)' },
    ],
    code: `#include <SPI.h>
#include <LoRa.h>

void setup() {
  Serial.begin(9600);
  LoRa.setPins(10, 9, 2); // NSS, RST, DIO0
  if (!LoRa.begin(433E6)) { Serial.println("LoRa yok"); while (1); }
}

void loop() {
  LoRa.beginPacket();
  LoRa.print("Merhaba LoRa");
  LoRa.endPacket();
  delay(2000);
}`,
    caution: [
      'Hem besleme (3.3V, maks. 3,7 V) hem de SPI mantık pinleri (NSS, SCK, MOSI, RST) 3,3 V’tur; 5 V Arduino ile seviye dönüştürücü kullan.',
      'Gerçek modülde anten takılı değilken yayın yapmak RF çıkış katına zarar verir.',
      'Alıcı ve vericide aynı frekans (433E6 / 868E6), spreading factor (SF) ve bant genişliği (BW) ayarlanmalıdır.',
    ],
  },

  'rf433-tx': {
    purpose:
      '433,92 MHz bandında basit ASK/OOK modülasyonuyla kablosuz veri gönderen FS1000A verici modülüdür. Uzaktan kumanda ve tek yönlü sensör iletiminde kullanılır.',
    wiring: [
      { pin: 'VCC', connect: '5V (3–12 V destekler)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'D12' },
    ],
    code: `#include <RH_ASK.h>
#include <SPI.h>

RH_ASK rf(2000, 11, 12); // bps, rx=11, tx=12

void setup() {
  rf.init();
}

void loop() {
  const char *msg = "Merhaba";
  rf.send((uint8_t *)msg, strlen(msg));
  rf.waitPacketSent();
  delay(1000);
}`,
    caution: [
      'DATA pini HIGH olduğu sürece taşıyıcı sürekli yayın yapar; ham veri yerine RadioHead (RH_ASK) veya RCSwitch gibi kodlayıcı kütüphane kullan.',
      'Gerçek devrede menzil için ANT pedine ~17,3 cm çeyrek dalga tel anten lehimle.',
    ],
  },

  'rf433-rx': {
    purpose:
      '433,92 MHz ASK/OOK yayınlarını alan XY-MK-5V alıcı modülüdür. FS1000A vericisinden (rf433-tx) gelen sinyalleri DATA pininden dijital darbe olarak çıkarır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'DATA', connect: 'D11' },
    ],
    code: `#include <RH_ASK.h>
#include <SPI.h>

RH_ASK rf(2000, 11, 12); // rx=11

void setup() {
  Serial.begin(9600);
  rf.init();
}

void loop() {
  uint8_t buf[32];
  uint8_t len = sizeof(buf);
  if (rf.recv(buf, &len)) {
    buf[len] = 0;
    Serial.println((char *)buf);
  }
}`,
    caution: [
      'Sinyal yokken otomatik kazanç kontrolü nedeniyle DATA pininde sürekli rastgele gürültü görülür; bu normaldir, protokol kütüphanesi (RH_ASK / RCSwitch) bunu süzer.',
      '5 V besleme gerektirir; verici ile aynı bit hızı (bps) ve protokolü kullan.',
    ],
  },

  e32: {
    purpose:
      'EBYTE E32-433T20D UART tabanlı uzun menzilli LoRa radyo modülüdür. SPI kütüphanesi gerektirmeden seri port üzerinden şeffaf veya adresli kablosuz veri iletir.',
    wiring: [
      { pin: 'VCC', connect: '5V (veya 3.3V)' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'TXD', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RXD', connect: 'D11 (SoftwareSerial TX, 3,3 V mantık)' },
      { pin: 'M0 / M1', connect: 'GND / GND (Normal şeffaf mod)' },
      { pin: 'AUX', connect: 'D4 (meşgul/hazır takibi, isteğe bağlı)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial e32(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  e32.begin(9600); // varsayilan 9600 baud
}

void loop() {
  e32.println("E32 Test");
  delay(2000);
}`,
    caution: [
      'Çalışma modu M0/M1 pinleriyle seçilir: 00 = Normal, 11 = Ayar/Uyku (ayar komutları 9600 baud’da kabul edilir).',
      'İki modülün haberleşmesi için aynı kanal ve uyumlu adres ayarlarına sahip olması gerekir.',
      'RXD, M0 ve M1 pinleri 3,3 V mantık seviyesindedir; 5 V Arduino’da gerilim bölücü kullan.',
    ],
  },

  'sbus-receiver': {
    purpose:
      'RC kumandalar için 16 orantılı kanalı (172–1811 aralığı) tek bir seri hat üzerinden 100.000 baud (8E2, ters çevrilmiş) ile gönderen Futaba/FrSky tipi SBUS alıcıdır.',
    wiring: [
      { pin: 'VCC', connect: '5V' },
      { pin: 'GND', connect: 'GND' },
      { pin: 'SBUS', connect: 'Donanım UART RX (ters çeviriciyle; Mega RX1 D19 veya ESP32)' },
    ],
    code: `// Mega/ESP32 donanim seri portuyla SBUS (100000 baud, 8E2) okuma
byte frame[25];

void setup() {
  Serial.begin(115200);
  Serial1.begin(100000, SERIAL_8E2); // alici ciktisi inverter'dan geciyor (varsayilan)
}

void loop() {
  if (Serial1.available() >= 25 && Serial1.read() == 0x0F) {
    Serial1.readBytes(frame + 1, 24);
    int ch1 = (frame[1] | (frame[2] << 8)) & 0x07FF;
    Serial.println(ch1); // orta ~992
  }
}`,
    caution: [
      'Gerçek SBUS sinyali mantık olarak ters çevrilmiştir (inverted UART); AVR kartlarda harici NPN transistörlü inverter gerekir. Simülatör varsayılan olarak inverter sonrası sinyali verir; ham sinyali denemek için “Ters çevrilmiş ham sinyal” kutusunu işaretle (ESP32’de Serial1.begin(100000, SERIAL_8E2, RX, TX, true) ile çözülür).',
      '100.000 baud 8E2 hızını SoftwareSerial desteklemez; donanım UART (Mega Serial1–3, ESP32, Pico) kullan.',
      'Kanal orta değeri 992, uç değerler 172–1811’dir; failsafe ve kare kaybı bayraklarını kontrol et.',
    ],
  },

  esp01: {
    purpose:
      'AT komutlarıyla Arduino’ya Wi-Fi ve TCP/HTTP ağ bağlantısı kazandıran ESP8266 tabanlı kablosuz modüldür. Seri port (UART) üzerinden yönetilir.',
    wiring: [
      { pin: 'VCC', connect: '3.3V harici regülatör (kesinlikle 5V değil)' },
      { pin: 'GND', connect: 'GND (ortak toprak)' },
      { pin: 'CH_PD', connect: '3.3V (10 kΩ pull-up ile; etkinleştirme)' },
      { pin: 'TX', connect: 'D10 (SoftwareSerial RX)' },
      { pin: 'RX', connect: '1 kΩ + 2 kΩ bölücüyle D11 (SoftwareSerial TX)' },
      { pin: 'RST / GPIO0 / GPIO2', connect: 'Boş (veya 3.3V’a 10 kΩ pull-up)' },
    ],
    code: `#include <SoftwareSerial.h>

SoftwareSerial esp(10, 11); // RX=10, TX=11

void setup() {
  Serial.begin(9600);
  esp.begin(9600); // AT+UART_DEF=9600,8,1,0,0 ile 9600'a alinmis modul
  esp.println("AT");
}

void loop() {
  if (esp.available()) Serial.write(esp.read());
  if (Serial.available()) esp.write(Serial.read());
}`,
    caution: [
      'Besleme kesinlikle 3,3 V (maks. 3,6 V) olmalıdır ve Wi-Fi yayınında ~200 mA çeker; Uno’nun 3.3V pini yetersiz kalır, harici 3,3 V regülatör (AMS1117) kullan.',
      'CH_PD pini 3.3V’a bağlanmazsa modül hiç açılmaz; GPIO0 ve GPIO2 normal çalışmada HIGH veya boşta olmalıdır.',
      'RX pini 3,3 V mantıktır (1 kΩ + 2 kΩ bölücü kullan). Varsayılan hız 115200 baud’dur; Uno SoftwareSerial’de kararlılık için 9600 baud’a düşür veya Mega Serial1 kullan.',
    ],
  },
};
