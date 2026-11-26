# Dev Board Simulator

**English** · [Türkçe](README.tr.md)

A desktop circuit and module simulator for Arduino, Raspberry Pi Pico and ESP32. Sketches are compiled with the real toolchain (arduino-cli) and the resulting machine code is executed instruction by instruction, so the simulation is an emulation of the actual firmware, not an interpreter that imitates Arduino.

![Screenshot](docs/screenshot.png)

## Features

- **Boards:** Arduino Uno, Nano, Mega 2560 (avr8js), Raspberry Pi Pico (rp2040js), ESP32 and ESP32-C3 (Espressif QEMU).
- **90+ parts:** LED, button, potentiometer, breadboard, relay, motor drivers (L298N, stepper, servo), displays (I²C LCD, SSD1306 OLED, ILI9341 TFT, TM1637, NeoPixel), sensors (DHT, DS18B20, HC-SR04, MPU6050, BMP280, GPS…), wireless modules (nRF24, LoRa, 433 MHz, HC-05 Bluetooth, RFID) and more.
- **Electrical solver:** The circuit is solved with nodal analysis; pin voltages, LED current and brightness, short circuits, overcurrent and wrong supply wiring are reported as warnings with concrete suggestions.
- **Editor:** Monaco-based code editor, compile errors marked on their lines, drag-and-drop circuit canvas, automatic wire routing.
- **Tools:** Serial monitor, logic analyzer (I²C and UART decoding), pin meter.
- **Examples:** 36 ready-made projects under `examples/` (open them with the "Examples…" button in the toolbar).
- **Languages:** UI, warnings and examples in English and Turkish; the app starts in Turkish if the OS language is Turkish, English otherwise (switchable from the toolbar).
- **Headless runs:** Run a simulation from the command line and check its serial output (for CI and tests).

## Download

Get the Windows installer or the portable zip from the [Releases](https://github.com/AhmetEminArslanbas/dev-board-simulator/releases) page.

## Building from source

### Requirements

- Windows 10/11 (64-bit)
- [Node.js](https://nodejs.org/) 22 or newer
- Internet connection (Arduino cores are downloaded automatically on the first compile)

### Setup

```powershell
git clone https://github.com/AhmetEminArslanbas/dev-board-simulator.git
cd dev-board-simulator
npm install
powershell -ExecutionPolicy Bypass -File tools\fetch-arduino-cli.ps1
```

`fetch-arduino-cli.ps1` downloads arduino-cli v1.6.0 into `tools/arduino-cli/`. Board cores (`arduino:avr`, `rp2040:rp2040`, `esp32:esp32`) are installed on first use and kept under `%LOCALAPPDATA%\arduino-sim`.

### Running

```powershell
# Development mode (hot reload)
npm run dev

# Build and open as a normal window
cd apps\desktop
npx electron-vite build
npx electron .
```

### Executable and installer

```powershell
cd apps\desktop
npm run pack   # release\win-unpacked\Arduino Simulasyon.exe
npm run dist   # NSIS installer under release\
```

`dist` bundles the AVR core into the installer, so an installed app can do its first Arduino compile offline.

## ESP32 support (optional)

ESP32 boards run on Espressif's QEMU fork. Two options:

1. **Prebuilt release:** Download the Windows `qemu-xtensa` and `qemu-riscv32` archives from [espressif/qemu](https://github.com/espressif/qemu/releases) and extract them under `tools/qemu-esp32/` (`bin/qemu-system-xtensa.exe` must exist). Serial and Wi-Fi/BLE emulation work, but without the GPIO bridge pin-level parts cannot be connected to the ESP32.
2. **Bridged build (recommended):** With [MSYS2](https://www.msys2.org/) installed:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\build-qemu.ps1
   ```
   This builds QEMU from source with the patch in `tools/qemu-patches/` and puts it under `tools/qemu-esp32-custom/`. With this build GPIO, ADC, I²C and SPI parts are simulated together with the ESP32.

Without QEMU the app still works; only ESP32 boards cannot be started.

## Command line

```powershell
npm test                 # unit tests (vitest)
npm run typecheck        # TypeScript type check
npm run validate         # example circuit scenarios (slow; -- --filter <name>)
npm run sim -- run examples/button-led --until 2s --expect "ready"
```

## Project layout

| Folder | Contents |
| --- | --- |
| `packages/sim-core` | Virtual clock, event queue, circuit solver (nets + Thevenin sources), UART, i18n |
| `packages/mcu-avr` | Uno / Nano / Mega (avr8js) |
| `packages/mcu-rp2040` | Raspberry Pi Pico (rp2040js) |
| `packages/mcu-esp32` | ESP32 / ESP32-C3 (QEMU process and GPIO bridge) |
| `packages/parts` | Part models |
| `packages/compiler` | arduino-cli wrapper (cached builds, error parsing) |
| `packages/project` | `diagram.json` format, part registry, simulation setup |
| `packages/cli` | Headless runner |
| `apps/desktop` | Electron app (React, Monaco, Wokwi Elements) |
| `examples/` | Example projects (`diagram.json` + `sketch.ino`; English sketches in `en/`) |
| `validation/` | Scenario-based validation suite |

### Adding a new part

1. Write the model under `packages/parts/src` as a subclass of `Part`.
2. Register it in `PART_FACTORIES` in `packages/project/src/index.ts` and add its id prefix to `ID_PREFIX` in `packages/project/src/editing.ts`.
3. Add its visual to `apps/desktop/src/renderer/src/canvas/visuals.ts`. Pin names must match the visual component's `pinInfo` names.
4. Write its test under `packages/parts/test`.

User-facing text is written inline in both languages with `t('Türkçe', 'English')` from `@sim/core`.

## Acknowledgements

- [avr8js](https://github.com/wokwi/avr8js), [rp2040js](https://github.com/wokwi/rp2040js) and [Wokwi Elements](https://github.com/wokwi/wokwi-elements) by Wokwi
- [Espressif QEMU](https://github.com/espressif/qemu)
- [arduino-cli](https://github.com/arduino/arduino-cli)
- [Monaco Editor](https://github.com/microsoft/monaco-editor), [Electron](https://www.electronjs.org/), [React](https://react.dev/)

## License

[GNU GPL v3.0](LICENSE)
