import { Part, PartState, Pin, t } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { DiodeElement } from './led';
import { Hd44780 } from './hd44780';

const LOGIC_REFERENCE = 5;
const BACKLIGHT_VF = 3.0;
const BACKLIGHT_SERIES = 10;
const BACKLIGHT_ON_CURRENT = 0.002;
const BACKLIGHT_WARN_CURRENT = 0.06;
/** V0 at or below this shows full contrast; at or above CONTRAST_MAX_VOLTAGE the characters vanish. */
const CONTRAST_FULL_VOLTAGE = 1.5;
const CONTRAST_MAX_VOLTAGE = 4;
const DATA_PINS = ['D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7'];

/** HD44780 character LCD 16x2 in parallel mode (4- or 8-bit), clocked by the falling edge of E. */
export class LcdParallel extends Part {
  readonly lcd: Hd44780;
  private readonly vss: Pin;
  private readonly vdd: Pin;
  private readonly v0: Pin;
  private readonly rs: Pin;
  private readonly rw: Pin;
  private readonly enable: Pin;
  private readonly data: Pin[];
  private readonly backlightDiode: DiodeElement;
  private enableHigh = false;
  private busyWarned = false;
  private rwWarned = false;

  constructor(id: string, cols = 16, rows = 2) {
    super(id, 'lcd1602');
    this.vss = this.addPin('VSS');
    this.vdd = this.addPin('VDD');
    watchSupply(this, this.vdd, this.vss, { name: 'LCD', max: 7, current: 0.0015 });
    this.v0 = this.addPin('V0');
    this.rs = this.addPin('RS');
    this.rw = this.addPin('RW');
    this.enable = this.addPin('E');
    this.data = DATA_PINS.map((name) => this.addPin(name));
    const anode = this.addPin('A');
    const cathode = this.addPin('K');
    this.backlightDiode = this.addElement(new DiodeElement(anode, cathode, BACKLIGHT_VF, BACKLIGHT_SERIES));
    this.backlightDiode.onSolved = () => this.checkBacklightCurrent();
    this.lcd = new Hd44780(cols, rows);
  }

  protected onAttach(): void {
    this.enable.onChange(() => this.onEnableChange());
  }

  get powered(): boolean {
    return hasSource(this.vdd) && this.vdd.voltage - this.vss.voltage > 4 && this.vss.voltage < 0.8;
  }

  /** 0 (characters invisible) .. 1 (full contrast), from the V0 pin voltage; a floating V0 shows nothing. */
  get contrast(): number {
    const v = this.v0.voltage - this.vss.voltage;
    if (Number.isNaN(v)) return 0;
    if (v <= CONTRAST_FULL_VOLTAGE) return 1;
    if (v >= CONTRAST_MAX_VOLTAGE) return 0;
    return (CONTRAST_MAX_VOLTAGE - v) / (CONTRAST_MAX_VOLTAGE - CONTRAST_FULL_VOLTAGE);
  }

  getState(): PartState {
    const cursor = this.lcd.cursorPosition();
    const on = this.powered;
    const contrast = on ? this.contrast : 0;
    const visible = contrast > 0.15;
    return {
      characters: on && visible ? this.lcd.visibleCharacters() : [],
      cgram: Array.from(this.lcd.cgram),
      backlight: on && this.backlightDiode.current > BACKLIGHT_ON_CURRENT,
      contrast,
      cursor: on && visible && this.lcd.cursorOn && !!cursor,
      blink: on && visible && this.lcd.blinkOn && !!cursor,
      cursorX: cursor?.x ?? 0,
      cursorY: cursor?.y ?? 0,
    };
  }

  private onEnableChange(): void {
    const high = this.enable.isHigh(LOGIC_REFERENCE, this.enableHigh);
    const wasHigh = this.enableHigh;
    this.enableHigh = high;
    if (!wasHigh || high) return;
    if (!this.powered) {
      warnUnpowered(this, t('LCD modülünün (komutları işlemiyor)', 'LCD module (not processing commands)'), 'VDD', '5V');
      return;
    }
    this.checkWiring();
    if (this.rw.isHigh(LOGIC_REFERENCE)) return;
    let value = 0;
    for (let i = 0; i < 8; i++) if (this.data[i].isHigh(LOGIC_REFERENCE)) value |= 1 << i;
    const accepted = this.lcd.latch(this.rs.isHigh(LOGIC_REFERENCE), value, this.sim.now);
    if (!accepted) this.warnBusy();
  }

  private checkWiring(): void {
    if (this.rwWarned || !Number.isNaN(this.rw.voltage)) return;
    this.rwWarned = true;
    this.sim.circuit.warn(
      `${this.id}:rw-floating`,
      t(`${this.id}: RW pini boşta; gerçek LCD'de yazma modu belirsiz kalır.`, `${this.id}: RW pin is floating; write mode is undefined on a real LCD.`),
      'warning',
      {
        partId: this.id,
        hint: t(
          "RW pinini GND'ye bağla (yalnızca yazıyorsan). LiquidCrystal kütüphanesi RW'yi sürmez.",
          'Connect the RW pin to GND (when write-only). The LiquidCrystal library does not drive RW.',
        ),
      },
    );
  }

  private checkBacklightCurrent(): void {
    const current = this.backlightDiode.current;
    if (current <= BACKLIGHT_WARN_CURRENT) return;
    this.sim.circuit.warn(
      `${this.id}:backlight-current`,
      t(
        `${this.id}: arka ışık LED'i ${(current * 1000).toFixed(0)} mA çekiyor (önerilen ~20 mA).`,
        `${this.id}: backlight LED is drawing ${(current * 1000).toFixed(0)} mA (~20 mA recommended).`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "A (anot) pinini 5V'a ~220 Ω dirençle bağla, K (katot) pinini GND'ye bağla. Dirençsiz bağlantı LED'i ısıtır.",
          'Connect A (anode) to 5V through a ~220 Ω resistor and K (cathode) to GND. Without a resistor the LED overheats.',
        ),
      },
    );
  }

  private warnBusy(): void {
    if (this.busyWarned) return;
    this.busyWarned = true;
    this.sim.circuit.warn(
      `${this.id}:busy`,
      t(`${this.id}: LCD meşgulken komut gönderildi ve kayboldu.`, `${this.id}: command sent while LCD was busy and was dropped.`),
      'warning',
      {
        partId: this.id,
        hint: t(
          'clear() ve home() ~1,5 ms sürer; ardından hemen yazılan karakterler kaybolur. Kütüphane fonksiyonlarını kullan ' +
            'ya da kendi sürücünde bu komutlardan sonra delay(2) ekle. Ekranı her döngüde clear() etmek yerine setCursor() + üzerine yaz.',
          'clear() and home() take ~1.5 ms; characters written right after them are dropped. Use the library functions ' +
            'or add delay(2) after these commands in a custom driver. Prefer setCursor() + overwrite instead of calling clear() every loop.',
        ),
      },
    );
  }
}
