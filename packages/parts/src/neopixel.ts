import { MCU_OUTPUT_RESISTANCE, Part, PartState, Pin, t, us } from '@sim/core';
import { hasSource, warnUnpowered, watchSupply } from './diagnostics';

export type NeoPixelType = 'neopixel' | 'neopixel-ring' | 'neopixel-matrix';
export type NeoPixelLayout = 'rows' | 'serpentine';

/** A high pulse longer than this is a 1 bit (T0H ~0.35 us, T1H ~0.7 us). */
const ONE_PULSE_NS = 600;
/** WS2812 latches after 50 us LOW (WS2812B datasheet says 280 us; both are accepted). */
const LATCH_NS = us(50);
const FORWARD_DELAY_NS = us(1);
const LOGIC_REFERENCE = 5;
const CHANNEL_MA = 20;
const USB_LIMIT_MA = 500;
export const NEOPIXEL_MAX = 1024;
/** Wire order is G, R, B; this maps the n-th received byte to the R/G/B slot. */
const WIRE_TO_RGB = [1, 0, 2];

/**
 * WS2812B chain (single LED, ring or strip/matrix) decoded from DIN pulse widths. Bits beyond the part's own LEDs are
 * re-emitted on DOUT (delayed by 1 us) so parts can be daisy-chained.
 */
export class NeoPixel extends Part {
  readonly din: Pin;
  readonly dout: Pin;
  private readonly vcc: Pin;
  private readonly gnd: Pin;
  private readonly pending: Uint8Array;
  private readonly colors: Uint8Array;
  private snapshot: Uint8Array | null = null;
  private level = false;
  private riseAt = 0;
  private fallAt = 0;
  private edgeGeneration = 0;
  private inFrame = false;
  private frameOn = false;
  private forwarding = false;
  private ledIndex = 0;
  private bitInLed = 0;
  private currentByte = 0;
  private currentMa = 0;

  constructor(
    id: string,
    readonly kind: NeoPixelType,
    readonly count: number,
    readonly cols = count,
    readonly layout: NeoPixelLayout = 'rows',
  ) {
    super(id, kind);
    const single = kind === 'neopixel';
    this.vcc = this.addPin(single ? 'VDD' : 'VCC');
    this.gnd = this.addPin(single ? 'VSS' : 'GND');
    watchSupply(this, this.vcc, this.gnd, { name: 'NeoPixel', max: 5.5, current: () => this.supplyCurrent() });
    this.din = this.addPin('DIN');
    this.dout = this.addPin('DOUT');
    this.pending = new Uint8Array(count * 3);
    this.colors = new Uint8Array(count * 3);
  }

  protected onAttach(): void {
    this.din.onChange(() => this.onDinChange());
  }

  get powered(): boolean {
    return hasSource(this.vcc) && this.vcc.voltage - this.gnd.voltage > 3.3 && this.gnd.voltage < 0.8;
  }

  /** WS2812B: ~1 mA per idle pixel plus up to 20 mA per fully lit colour channel. */
  supplyCurrent(): number {
    let level = 0;
    for (const c of this.colors) level += c;
    return this.count * 0.001 + (level / 255) * 0.02;
  }

  /** Colour of the n-th LED in chain order. */
  color(index: number): { r: number; g: number; b: number } {
    return { r: this.colors[index * 3], g: this.colors[index * 3 + 1], b: this.colors[index * 3 + 2] };
  }

  getState(): PartState {
    const powered = this.powered;
    this.snapshot ??= this.colors.slice();
    return {
      powered,
      pixels: this.count,
      cols: this.cols,
      layout: this.layout,
      colors: powered ? this.snapshot : new Uint8Array(this.count * 3),
      currentMa: powered ? this.currentMa : 0,
    };
  }

  private onDinChange(): void {
    const high = this.din.isHigh(LOGIC_REFERENCE, this.level);
    if (high === this.level) return;
    this.level = high;
    if (high) this.onRise(this.sim.now);
    else this.onFall(this.sim.now);
  }

  private onRise(now: number): void {
    this.edgeGeneration++;
    if (!this.inFrame || now - this.fallAt >= LATCH_NS) this.startFrame();
    this.riseAt = now;
    this.forwarding = this.frameOn && this.ledIndex >= this.count;
    if (this.forwarding) this.forward(true);
  }

  private onFall(now: number): void {
    this.fallAt = now;
    if (!this.frameOn) return;
    if (this.forwarding) this.forward(false);
    else this.currentByte = (this.currentByte << 1) | (now - this.riseAt >= ONE_PULSE_NS ? 1 : 0);
    if (++this.bitInLed % 8 === 0 && this.ledIndex < this.count) this.storeByte();
    if (this.bitInLed < 24) return;
    this.bitInLed = 0;
    this.ledIndex++;
    const generation = this.edgeGeneration;
    this.sim.schedule(LATCH_NS, () => {
      if (generation === this.edgeGeneration && this.inFrame) this.latch();
    });
  }

  private storeByte(): void {
    const channel = (this.bitInLed >> 3) - 1;
    this.pending[this.ledIndex * 3 + WIRE_TO_RGB[channel]] = this.currentByte;
    this.currentByte = 0;
  }

  private startFrame(): void {
    if (this.inFrame && this.frameOn) this.latch();
    this.inFrame = true;
    this.ledIndex = 0;
    this.bitInLed = 0;
    this.currentByte = 0;
    this.frameOn = this.powered;
    if (!this.frameOn) {
      warnUnpowered(this, t("NeoPixel'in (veri gelmesine rağmen)", 'NeoPixel (despite receiving data)'), this.kind === 'neopixel' ? 'VDD' : 'VCC', '5V');
    }
  }

  private latch(): void {
    const complete = Math.min(this.count, this.ledIndex);
    this.colors.set(this.pending.subarray(0, complete * 3));
    this.snapshot = null;
    this.inFrame = false;
    this.ledIndex = 0;
    this.bitInLed = 0;
    this.forwarding = false;
    this.updateCurrent();
  }

  private forward(high: boolean): void {
    const voltage = Number.isNaN(this.vcc.voltage) ? LOGIC_REFERENCE : this.vcc.voltage;
    this.sim.schedule(FORWARD_DELAY_NS, () => this.dout.drive(high ? voltage : 0, MCU_OUTPUT_RESISTANCE));
  }

  private updateCurrent(): void {
    let sum = 0;
    for (let i = 0; i < this.colors.length; i++) sum += this.colors[i];
    this.currentMa = (sum / 255) * CHANNEL_MA;
    if (this.currentMa <= USB_LIMIT_MA) return;
    this.sim.circuit.warn(
      `${this.id}:current`,
      t(
        `${this.id}: ${this.count} LED yaklaşık ${Math.round(this.currentMa)} mA çekiyor; USB portu 500 mA verir.`,
        `${this.id}: ${this.count} LEDs draw about ${Math.round(this.currentMa)} mA; a USB port supplies 500 mA.`,
      ),
      'warning',
      {
        partId: this.id,
        hint: t(
          "Şeridi Arduino'nun 5V pininden değil harici 5 V güç kaynağından besle (GND'leri ortak bağla), besleme uçlarına " +
            '1000 µF kondansatör koy, DIN hattına 330 Ω seri direnç ekle ve parlaklığı düşür (strip.setBrightness). ' +
            'Her LED tam beyazda ~60 mA çeker.',
          'Power the strip from an external 5 V supply instead of the Arduino 5V pin (with a common GND), add a ' +
            '1000 µF capacitor across power, a 330 Ω series resistor on DIN, and lower brightness (strip.setBrightness). ' +
            'Each LED draws ~60 mA at full white.',
        ),
      },
    );
  }
}
