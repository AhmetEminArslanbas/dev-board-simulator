import { I2cTarget, Part, PartState, Pin, t } from '@sim/core';
import { I2C_MODULE_PULLUP, hasSource, warnUnpowered, watchSupply } from './diagnostics';
import { ResistanceElement } from './passive';
import { Hd44780 } from './hd44780';

// PCF8574 "LCD backpack" wiring: P0=RS, P1=RW, P2=E, P3=backlight, P4..P7=D4..D7.
const RS = 0x01;
const EN = 0x04;
const BACKLIGHT = 0x08;

/** Character LCD (16x2 / 20x4) with a PCF8574 I2C backpack, default address 0x27. */
export class LcdI2c extends Part implements I2cTarget {
  readonly sda: Pin;
  readonly scl: Pin;
  readonly vcc: Pin;
  readonly gnd: Pin;
  readonly lcd: Hd44780;
  private port = 0xff;
  private busyWarned = false;

  constructor(
    id: string,
    readonly address = 0x27,
    cols = 16,
    rows = 2,
  ) {
    super(id, cols === 20 ? 'lcd2004-i2c' : 'lcd1602-i2c');
    this.gnd = this.addPin('GND');
    this.vcc = this.addPin('VCC');
    this.sda = this.addPin('SDA');
    this.scl = this.addPin('SCL');
    // PCF8574 backpacks carry 4.7 kΩ pull-ups on SDA/SCL.
    this.addElement(new ResistanceElement(this.sda, this.vcc, I2C_MODULE_PULLUP));
    this.addElement(new ResistanceElement(this.scl, this.vcc, I2C_MODULE_PULLUP));
    this.lcd = new Hd44780(cols, rows);
    watchSupply(this, this.vcc, this.gnd, { name: 'LCD', max: 7, current: () => ((this.port & BACKLIGHT) !== 0 ? 0.025 : 0.002) });
  }

  get powered(): boolean {
    return hasSource(this.vcc) && this.vcc.voltage - this.gnd.voltage > 4 && this.gnd.voltage < 0.8;
  }

  i2cAddress(): number {
    return this.address;
  }

  i2cStart(): boolean {
    if (!this.powered) {
      warnUnpowered(this, t("LCD modülünün (I2C'ye cevap vermiyor)", 'LCD module (not responding to I2C)'));
      return false;
    }
    return true;
  }

  i2cWrite(byte: number): boolean {
    const previous = this.port;
    this.port = byte;
    if (previous & EN && !(byte & EN)) {
      const accepted = this.lcd.latch((previous & RS) !== 0, previous & 0xf0, this.sim.now);
      if (!accepted && !this.busyWarned) {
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
    return true;
  }

  i2cRead(): number {
    return this.port;
  }

  i2cStop(): void {}

  getState(): PartState {
    const cursor = this.lcd.cursorPosition();
    const on = this.powered;
    return {
      characters: on ? this.lcd.visibleCharacters() : [],
      cgram: Array.from(this.lcd.cgram),
      backlight: on && (this.port & BACKLIGHT) !== 0,
      cursor: on && this.lcd.cursorOn && !!cursor,
      blink: on && this.lcd.blinkOn && !!cursor,
      cursorX: cursor?.x ?? 0,
      cursorY: cursor?.y ?? 0,
    };
  }
}
