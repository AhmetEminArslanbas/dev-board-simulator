import { NS_PER_S, Part, PartInputAction, PartState, Pin, ScheduledEvent, ms, t, us } from '@sim/core';
import { warnUnpowered, watchSupply } from './diagnostics';

const supplyOk = (vcc: Pin, gnd: Pin, min: number): boolean => {
  const v = vcc.voltage - gnd.voltage;
  return !Number.isNaN(v) && v >= min;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const SOUND_SPEED_CM_PER_NS = 343e2 / NS_PER_S;
const SR04_BURST_DELAY = us(460); // 8 x 40 kHz burst before ECHO rises
const SR04_NO_ECHO = ms(38); // out of range: ECHO stays high for ~38 ms
const SR04_MAX_CM = 400;
const SR04_MIN_CM = 2;

/** HC-SR04 ultrasonic ranger: a >=10 us TRIG pulse makes ECHO go high for the sound's round-trip time. */
export class HcSr04 extends Part {
  readonly vcc = this.addPin('VCC');
  readonly trig = this.addPin('TRIG');
  readonly echo = this.addPin('ECHO');
  readonly gnd = this.addPin('GND');
  private trigRise = -1;
  private busy = false;
  measurements = 0;

  constructor(
    id: string,
    public distanceCm = 100,
  ) {
    super(id, 'hc-sr04');
    this.trig.onChange(() => this.onTrig());
    this.vcc.onChange(() => this.updateIdle());
    watchSupply(this, this.vcc, this.gnd, { name: 'HC-SR04', max: 6, current: 0.015 });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'set' && key === 'distance' && value !== undefined) this.distanceCm = clamp(value, 0, 1000);
  }

  getState(): PartState {
    return { distance: this.distanceCm, measuring: this.busy };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.updateIdle());
  }

  private get powered(): boolean {
    return supplyOk(this.vcc, this.gnd, 4.5);
  }

  private updateIdle(): void {
    if (this.busy) return;
    if (this.powered) this.echo.drive(0);
    else this.echo.release();
  }

  private onTrig(): void {
    const high = this.trig.isHigh(5, false);
    if (high) {
      if (this.trigRise < 0) this.trigRise = this.sim.now;
      return;
    }
    if (this.trigRise < 0) return;
    const width = this.sim.now - this.trigRise;
    this.trigRise = -1;
    if (this.busy || width < us(8)) return;
    if (!this.powered) {
      warnUnpowered(this, t("HC-SR04'ün", 'HC-SR04'));
      return;
    }
    this.busy = true;
    this.measurements++;
    const d = this.distanceCm;
    const inRange = d >= SR04_MIN_CM && d <= SR04_MAX_CM;
    const echoTime = inRange ? (2 * d) / SOUND_SPEED_CM_PER_NS : SR04_NO_ECHO;
    this.sim.schedule(SR04_BURST_DELAY, () => {
      this.echo.drive(5);
      this.sim.schedule(echoTime, () => {
        this.echo.drive(0);
        this.busy = false;
        this.updateIdle();
      });
    });
  }
}

const PIR_OUTPUT_HIGH = 3.3; // HC-SR501 output stage runs from its 3.3 V regulator

/** HC-SR501 PIR motion sensor: OUT goes high for `holdSeconds` after motion (retriggerable). */
export class PirSensor extends Part {
  readonly vcc = this.addPin('VCC');
  readonly out = this.addPin('OUT');
  readonly gnd = this.addPin('GND');
  private active = false;
  private timer: ScheduledEvent | null = null;

  constructor(
    id: string,
    public holdSeconds = 5,
  ) {
    super(id, 'pir');
    this.vcc.onChange(() => this.drive());
    watchSupply(this, this.vcc, this.gnd, { name: 'HC-SR501', max: Infinity, current: 0.00006 });
  }

  get motionDetected(): boolean {
    return this.active;
  }

  /** Something moved in front of the sensor. */
  trigger(): void {
    if (!supplyOk(this.vcc, this.gnd, 4.5)) {
      warnUnpowered(this, t('PIR sensörünün', 'PIR sensor'));
      return;
    }
    this.active = true;
    this.drive();
    this.sim.cancel(this.timer);
    this.timer = this.sim.schedule(this.holdSeconds * NS_PER_S, () => {
      this.timer = null;
      this.active = false;
      this.drive();
    });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action === 'press') this.trigger();
    else if (action === 'set' && key === 'delay' && value !== undefined) this.holdSeconds = clamp(value, 0.5, 300);
  }

  getState(): PartState {
    return { motion: this.active };
  }

  protected onAttach(): void {
    this.sim.schedule(0, () => this.drive());
  }

  private drive(): void {
    if (!supplyOk(this.vcc, this.gnd, 4.5)) this.out.release();
    else this.out.drive(this.active ? PIR_OUTPUT_HIGH : 0, 100);
  }
}

// DHT22 / AM2302 single-wire timing (datasheet typical values).
const DHT_MIN_START = us(800);
const DHT11_MIN_START = ms(15);
const DHT_RESPONSE_DELAY = us(30);
const DHT_RESPONSE_LOW = us(80);
const DHT_RESPONSE_HIGH = us(80);
const DHT_BIT_LOW = us(50);
const DHT_BIT_0 = us(26);
const DHT_BIT_1 = us(70);
const DHT_OUTPUT_RESISTANCE = 50;

export type DhtVariant = 'dht22' | 'dht11';

/**
 * DHT22 (or DHT11) temperature/humidity sensor on an open-drain data line. The host pulls the line low for >=1 ms;
 * the sensor answers with an 80/80 us preamble and 40 bits (humidity x10, temperature x10, checksum).
 * The line needs a pull-up (INPUT_PULLUP or an external ~10 kΩ) for the high phases.
 * The DHT11 variant sends whole degrees/percent (0..50 degC, 20..90 %RH, start pulse >= 18 ms like the datasheet).
 */
export class Dht22 extends Part {
  readonly vcc = this.addPin('VCC');
  readonly data = this.addPin('SDA');
  readonly nc = this.addPin('NC');
  readonly gnd = this.addPin('GND');
  private lowSince = -1;
  private responding = false;
  readings = 0;

  constructor(
    id: string,
    public temperature = 24,
    public humidity = 40,
    readonly variant: DhtVariant = 'dht22',
  ) {
    super(id, variant);
    this.data.onChange(() => this.onData());
    watchSupply(this, this.vcc, this.gnd, { name: 'DHT', max: 6, current: 0.001 });
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined) return;
    const [tMin, tMax, hMin, hMax] = this.variant === 'dht11' ? [0, 50, 20, 90] : [-40, 80, 0, 100];
    if (key === 'temperature') this.temperature = clamp(value, tMin, tMax);
    else if (key === 'humidity') this.humidity = clamp(value, hMin, hMax);
  }

  getState(): PartState {
    return { temperature: this.temperature, humidity: this.humidity };
  }

  /** The 5 bytes the sensor sends for the current readings. */
  frame(): number[] {
    if (this.variant === 'dht11') {
      const bytes = [Math.round(this.humidity), 0, Math.floor(Math.abs(this.temperature)), 0];
      if (this.temperature < 0) bytes[3] = 0x80;
      return [...bytes, bytes.reduce((a, b) => a + b, 0) & 0xff];
    }
    const h = Math.round(this.humidity * 10);
    const tAbs = Math.round(Math.abs(this.temperature) * 10);
    const t = this.temperature < 0 ? tAbs | 0x8000 : tAbs;
    const bytes = [h >> 8, h & 0xff, t >> 8, t & 0xff];
    return [...bytes, bytes.reduce((a, b) => a + b, 0) & 0xff];
  }

  private onData(): void {
    if (this.responding) return;
    const v = this.data.voltage;
    if (Number.isNaN(v)) return;
    if (v < 1.5) {
      if (this.lowSince < 0) this.lowSince = this.sim.now;
      return;
    }
    if (v < 3 || this.lowSince < 0) return;
    const lowFor = this.sim.now - this.lowSince;
    this.lowSince = -1;
    if (lowFor < (this.variant === 'dht11' ? DHT11_MIN_START : DHT_MIN_START)) return;
    if (!supplyOk(this.vcc, this.gnd, 3)) {
      warnUnpowered(
        this,
        this.variant === 'dht11' ? t("DHT11'in", 'DHT11') : t("DHT22'nin", 'DHT22'),
        'VCC',
        t('5V (ya da 3.3V)', '5V (or 3.3V)'),
      );
      return;
    }
    this.respond();
  }

  private respond(): void {
    this.responding = true;
    this.readings++;
    // [time offset, pull low?] steps; between low phases the line is released to the pull-up.
    const steps: [number, boolean][] = [];
    let t = DHT_RESPONSE_DELAY;
    const low = (d: number) => {
      steps.push([t, true]);
      t += d;
    };
    const high = (d: number) => {
      steps.push([t, false]);
      t += d;
    };
    low(DHT_RESPONSE_LOW);
    high(DHT_RESPONSE_HIGH);
    for (const byte of this.frame()) {
      for (let bit = 7; bit >= 0; bit--) {
        low(DHT_BIT_LOW);
        high((byte >> bit) & 1 ? DHT_BIT_1 : DHT_BIT_0);
      }
    }
    low(DHT_BIT_LOW);
    steps.push([t, false]);
    steps.forEach(([at, pullLow], i) =>
      this.sim.schedule(at, () => {
        if (pullLow) this.data.drive(0, DHT_OUTPUT_RESISTANCE);
        else this.release(i === steps.length - 1);
      }),
    );
  }

  private release(last: boolean): void {
    this.data.release();
    if (this.data.floating) {
      this.sim.circuit.warn(
        `${this.id}:pullup`,
        t(
          `${this.id}: ${this.variant.toUpperCase()} veri hattında pull-up yok; sensör hattı bıraktığında hat boşta kalıyor.`,
          `${this.id}: ${this.variant.toUpperCase()} data line has no pull-up; the line floats when the sensor releases it.`,
        ),
        'warning',
        {
          partId: this.id,
          hint: t(
            'Veri pini ile 5V arasına 4.7–10 kΩ direnç koy (Adafruit DHT kütüphanesi INPUT_PULLUP da kullanır ama uzun ' +
              'kabloda dahili ~35 kΩ yetmez). 3 pinli DHT modüllerinde bu direnç kartın üstünde zaten vardır.',
            'Place a 4.7–10 kΩ resistor between the data pin and 5V (the Adafruit DHT library enables INPUT_PULLUP, but the ' +
              'internal ~35 kΩ pull-up is too weak on long wires). 3-pin DHT modules already include this resistor onboard.',
          ),
        },
      );
    }
    if (last) this.responding = false;
  }
}
