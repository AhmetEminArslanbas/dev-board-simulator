# Geliştirici Kart Simülatörü

[English](README.md) · **Türkçe**

Arduino, Raspberry Pi Pico ve ESP32 için masaüstü devre ve modül simülatörü. Sketch gerçek derleyiciyle (arduino-cli) derlenir ve üretilen makine kodu komut komut çalıştırılır; yani simülasyon "Arduino'yu taklit eden" bir yorumlayıcı değil, gerçek firmware'in emülasyonudur.

![Ekran görüntüsü](docs/screenshot.png)

## Özellikler

- **Kartlar:** Arduino Uno, Nano, Mega 2560 (avr8js), Raspberry Pi Pico (rp2040js), ESP32 ve ESP32-C3 (Espressif QEMU).
- **90+ parça:** LED, buton, potansiyometre, breadboard, röle, motor sürücüler (L298N, step, servo), ekranlar (LCD I²C, OLED SSD1306, TFT ILI9341, TM1637, NeoPixel), sensörler (DHT, DS18B20, HC-SR04, MPU6050, BMP280, GPS…), kablosuz modüller (nRF24, LoRa, 433 MHz, HC-05 Bluetooth, RFID) ve daha fazlası.
- **Elektriksel çözüm:** Devre düğüm analiziyle çözülür; pin voltajları, LED akımı ve parlaklığı, kısa devre, aşırı akım, yanlış besleme gibi durumlar somut öneriler içeren uyarılarla bildirilir.
- **Editör:** Monaco tabanlı kod editörü, derleme hatalarının satıra işaretlenmesi, sürükle-bırak devre tuvali, otomatik kablo yönlendirme.
- **Araçlar:** Seri monitör, lojik analizör (I²C ve UART çözümleme), pin ölçer.
- **Örnekler:** `examples/` altında 36 hazır proje (uygulamada araç çubuğundaki "Örnekler…" düğmesinden açılır).
- **Dil:** Arayüz, uyarılar ve örnekler Türkçe ve İngilizce; sistem dili Türkçe ise Türkçe, değilse İngilizce açılır (araç çubuğundan değiştirilebilir).
- **Headless çalıştırma:** Komut satırından simülasyon koşup seri çıktıyı doğrulama (CI ve testler için).

## Hazır sürüm

[Releases](https://github.com/AhmetEminArslanbas/dev-board-simulator/releases) sayfasından Windows kurulum dosyasını ya da taşınabilir zip'i indirebilirsiniz.

## Kaynaktan derleme gereksinimleri

- Windows 10/11 (64 bit)
- [Node.js](https://nodejs.org/) 22 veya üstü
- İnternet bağlantısı (ilk derlemede Arduino çekirdekleri otomatik indirilir)

## Kurulum

```powershell
git clone https://github.com/AhmetEminArslanbas/dev-board-simulator.git
cd dev-board-simulator
npm install
powershell -ExecutionPolicy Bypass -File tools\fetch-arduino-cli.ps1
```

`fetch-arduino-cli.ps1`, arduino-cli v1.6.0'ı `tools/arduino-cli/` altına indirir. Kart çekirdekleri (`arduino:avr`, `rp2040:rp2040`, `esp32:esp32`) ilk kullanımda kendiliğinden kurulur ve `%LOCALAPPDATA%\arduino-sim` altında tutulur.

## Çalıştırma

```powershell
# Geliştirme modu (sıcak yeniden yükleme)
npm run dev

# Derleyip normal pencere olarak açma
cd apps\desktop
npx electron-vite build
npx electron .
```

### Exe ve kurulum dosyası

```powershell
cd apps\desktop
npm run pack   # release\win-unpacked\Arduino Simulasyon.exe
npm run dist   # release\ altında NSIS kurulum dosyası
```

`dist`, AVR çekirdeğini kurulum dosyasına gömer; böylece kurulan uygulama ilk Arduino derlemesini internetsiz yapabilir.

## ESP32 desteği (isteğe bağlı)

ESP32 kartları Espressif'in QEMU çatalında çalışır. İki seçenek var:

1. **Hazır sürüm:** [espressif/qemu](https://github.com/espressif/qemu/releases) sayfasından Windows için `qemu-xtensa` ve `qemu-riscv32` arşivlerini indirip `tools/qemu-esp32/` altına açın (`bin/qemu-system-xtensa.exe` bulunmalı). Seri port ve Wi-Fi/BLE benzetimi çalışır, ancak GPIO köprüsü olmadığı için pin seviyesindeki parçalar ESP32'ye bağlanamaz.
2. **Köprülü sürüm (önerilen):** [MSYS2](https://www.msys2.org/) kurulu iken
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build-qemu.ps1
   ```
   QEMU'yu `tools/qemu-patches/` yamasıyla kaynaktan derler ve `tools/qemu-esp32-custom/` altına koyar. Bu sürümde GPIO, ADC, I²C ve SPI parçaları ESP32 ile birlikte simüle edilir.

QEMU yoksa uygulama yine çalışır; yalnız ESP32 kartları başlatılamaz.

## Komut satırı

```powershell
npm test                 # birim testleri (vitest)
npm run typecheck        # TypeScript tip denetimi
npm run validate         # örnek devre senaryoları (uzun sürer; -- --filter <ad>)
npm run sim -- run examples/button-led --until 2s --expect "ready"
```

## Proje yapısı

| Klasör | İçerik |
| --- | --- |
| `packages/sim-core` | Sanal saat, olay kuyruğu, devre çözücü (net + Thevenin kaynakları), UART |
| `packages/mcu-avr` | Uno / Nano / Mega (avr8js) |
| `packages/mcu-rp2040` | Raspberry Pi Pico (rp2040js) |
| `packages/mcu-esp32` | ESP32 / ESP32-C3 (QEMU süreci ve GPIO köprüsü) |
| `packages/parts` | Parça modelleri |
| `packages/compiler` | arduino-cli sarmalayıcısı (önbellekli derleme, hata ayrıştırma) |
| `packages/project` | `diagram.json` biçimi, parça kayıt defteri, simülasyon kurulumu |
| `packages/cli` | Headless koşucu |
| `apps/desktop` | Electron uygulaması (React, Monaco, Wokwi Elements) |
| `examples/` | Örnek projeler (`diagram.json` + `sketch.ino`) |
| `validation/` | Senaryo tabanlı doğrulama paketi |

### Yeni parça eklemek

1. `packages/parts/src` altında `Part` sınıfından türeyen modeli yazın.
2. `packages/project/src/index.ts` içindeki `PART_FACTORIES`'e kaydedin, `packages/project/src/editing.ts` içindeki `ID_PREFIX`'e kimlik ön ekini ekleyin.
3. Görselini `apps/desktop/src/renderer/src/canvas/visuals.ts` içine ekleyin. Pin adları görsel bileşenin `pinInfo` adlarıyla aynı olmalı.
4. `packages/parts/test` altına testini yazın.

## Teşekkürler

- [avr8js](https://github.com/wokwi/avr8js), [rp2040js](https://github.com/wokwi/rp2040js) ve [Wokwi Elements](https://github.com/wokwi/wokwi-elements) — Wokwi
- [Espressif QEMU](https://github.com/espressif/qemu)
- [arduino-cli](https://github.com/arduino/arduino-cli)
- [Monaco Editor](https://github.com/microsoft/monaco-editor), [Electron](https://www.electronjs.org/), [React](https://react.dev/)

## Lisans

[GNU GPL v3.0](LICENSE)
