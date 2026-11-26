import { NS_PER_S, Part, PartInputAction, PartState, Pin, ScheduledEvent, UartTx, ms, t } from '@sim/core';
import { hasSource, warnUnpowered, watchLogicInputs, watchSupply } from './diagnostics';

const BAUD = 9600;
const LOGIC_VCC = 3.3;
const TX_RESISTANCE = 100;
const MIN_SUPPLY = 2.7;
const REPORT_INTERVAL = NS_PER_S;
const KNOTS_PER_KMH = 1 / 1.852;
const SATELLITE_IDS = [2, 5, 6, 9, 12, 13, 15, 17, 19, 24, 25, 29, 31, 10];

export interface Neo6mOptions {
  latitude?: number;
  longitude?: number;
  altitude?: number;
  /** km/h */
  speed?: number;
  course?: number;
  satellites?: number;
  fix?: boolean;
  /** Wall-clock time at simulation time 0; defaults to the PC clock. */
  startTime?: Date;
}

const checksum = (body: string): string => {
  let x = 0;
  for (let i = 0; i < body.length; i++) x ^= body.charCodeAt(i);
  return x.toString(16).toUpperCase().padStart(2, '0');
};

const sentence = (body: string): string => `$${body}*${checksum(body)}\r\n`;
const pad = (n: number, width = 2): string => String(Math.floor(n)).padStart(width, '0');

function formatCoordinate(value: number, degreeDigits: number, positive: string, negative: string): string {
  const abs = Math.abs(value);
  const degrees = Math.floor(abs);
  const minutes = ((abs - degrees) * 60).toFixed(5).padStart(8, '0');
  return `${pad(degrees, degreeDigits)}${minutes},${value >= 0 ? positive : negative}`;
}

/**
 * u-blox NEO-6M GPS module: once a second it sends GPGGA, GPGSA, GPGSV and GPRMC sentences with valid checksums at
 * 9600 baud. Without a fix the sentences carry empty fields, like a cold-starting receiver. Time comes from the
 * simulation clock. Not modelled: UBX configuration commands (bytes on RX are ignored), time to first fix, GLL/VTG.
 */
export class Neo6m extends Part {
  readonly vcc = this.addPin('VCC');
  readonly rx: Pin = this.addPin('RX');
  readonly tx: Pin = this.addPin('TX');
  readonly gnd = this.addPin('GND');
  latitude: number;
  longitude: number;
  altitude: number;
  speedKmh: number;
  course: number;
  satellites: number;
  fix: boolean;
  private readonly startMs: number;
  private uart!: UartTx;
  private timer: ScheduledEvent | null = null;
  private sentences = 0;

  constructor(id: string, options: Neo6mOptions = {}) {
    super(id, 'neo6m');
    watchSupply(this, this.vcc, this.gnd, { name: 'NEO-6M', max: Infinity, current: 0.045 });
    watchLogicInputs(this, [this.rx], 'NEO-6M');
    this.latitude = options.latitude ?? 39.9334;
    this.longitude = options.longitude ?? 32.8597;
    this.altitude = options.altitude ?? 850;
    this.speedKmh = options.speed ?? 0;
    this.course = options.course ?? 0;
    this.satellites = options.satellites ?? 8;
    this.fix = options.fix ?? true;
    this.startMs = (options.startTime ?? new Date()).getTime();
    this.vcc.onChange(() => this.onSupplyChange());
    this.gnd.onChange(() => this.onSupplyChange());
  }

  protected onAttach(): void {
    this.uart = new UartTx(this.sim, this.tx, BAUD, LOGIC_VCC, TX_RESISTANCE);
    this.sim.schedule(0, () => this.onSupplyChange());
    this.sim.schedule(ms(10), () => {
      if (!this.powered) warnUnpowered(this, t('NEO-6M modülünün', 'NEO-6M module'), 'VCC', '5V');
    });
  }

  get powered(): boolean {
    const g = Number.isNaN(this.gnd.voltage) ? 0 : this.gnd.voltage;
    const v = this.vcc.voltage - g;
    return hasSource(this.vcc) && !this.gnd.floating && !Number.isNaN(v) && g < 0.8 && v > MIN_SUPPLY;
  }

  getState(): PartState {
    return {
      powered: this.powered,
      fix: this.fix,
      latitude: this.latitude,
      longitude: this.longitude,
      altitude: this.altitude,
      speed: this.speedKmh,
      satellites: this.fix ? this.satellites : 0,
      time: this.utc().toISOString(),
      sentences: this.sentences,
    };
  }

  handleInput(action: PartInputAction, value?: number, key?: string): void {
    if (action !== 'set' || value === undefined || Number.isNaN(value)) return;
    switch (key) {
      case 'latitude':
        this.latitude = Math.max(-90, Math.min(90, value));
        break;
      case 'longitude':
        this.longitude = Math.max(-180, Math.min(180, value));
        break;
      case 'altitude':
        this.altitude = value;
        break;
      case 'speed':
        this.speedKmh = Math.max(0, value);
        break;
      case 'course':
        this.course = ((value % 360) + 360) % 360;
        break;
      case 'satellites':
        this.satellites = Math.max(0, Math.min(12, Math.round(value)));
        break;
      case 'fix':
        this.fix = value > 0;
        break;
    }
  }

  private utc(): Date {
    return new Date(this.startMs + this.sim.now / 1e6);
  }

  private onSupplyChange(): void {
    if (!this.uart) return;
    if (this.powered && !this.timer) {
      this.uart.idle();
      this.timer = this.sim.schedule(REPORT_INTERVAL, () => this.report());
    } else if (!this.powered && this.timer) {
      this.sim.cancel(this.timer);
      this.timer = null;
      this.tx.release();
    }
  }

  private report(): void {
    this.timer = this.sim.schedule(REPORT_INTERVAL, () => this.report());
    const t = this.utc();
    const time = `${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}${pad(t.getUTCSeconds())}.00`;
    const date = `${pad(t.getUTCDate())}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCFullYear() % 100)}`;
    const text = [this.gga(time), this.gsa(), ...this.gsv(), this.rmc(time, date)].join('');
    for (let i = 0; i < text.length; i++) this.uart.send(text.charCodeAt(i));
    this.sentences += 4;
  }

  private gga(time: string): string {
    if (!this.fix) return sentence('GPGGA,,,,,,0,00,99.99,,,,,,');
    const hdop = Math.max(0.8, 9 / Math.max(this.satellites, 1)).toFixed(2);
    const lat = formatCoordinate(this.latitude, 2, 'N', 'S');
    const lon = formatCoordinate(this.longitude, 3, 'E', 'W');
    return sentence(`GPGGA,${time},${lat},${lon},1,${pad(this.satellites)},${hdop},${this.altitude.toFixed(1)},M,36.0,M,,`);
  }

  private gsa(): string {
    if (!this.fix) return sentence('GPGSA,A,1,,,,,,,,,,,,,99.99,99.99,99.99');
    const used = SATELLITE_IDS.slice(0, Math.min(this.satellites, 12)).map((n) => pad(n));
    while (used.length < 12) used.push('');
    const mode = this.satellites >= 4 ? 3 : 2;
    return sentence(`GPGSA,A,${mode},${used.join(',')},${(18 / Math.max(this.satellites, 1)).toFixed(2)},${(9 / Math.max(this.satellites, 1)).toFixed(2)},1.50`);
  }

  private gsv(): string[] {
    const inView = this.fix ? Math.min(this.satellites + 2, SATELLITE_IDS.length) : 0;
    if (inView === 0) return [sentence('GPGSV,1,1,00')];
    const messages = Math.ceil(inView / 4);
    const result: string[] = [];
    for (let m = 0; m < messages; m++) {
      const fields: string[] = [];
      for (let i = m * 4; i < Math.min(inView, m * 4 + 4); i++) {
        const snr = i < this.satellites ? 30 + ((i * 7) % 15) : 0;
        fields.push(`${pad(SATELLITE_IDS[i])},${pad(15 + ((i * 13) % 70))},${pad((i * 47) % 360, 3)},${snr ? pad(snr) : ''}`);
      }
      result.push(sentence(`GPGSV,${messages},${m + 1},${pad(inView)},${fields.join(',')}`));
    }
    return result;
  }

  private rmc(time: string, date: string): string {
    if (!this.fix) return sentence('GPRMC,,V,,,,,,,,,,N');
    const lat = formatCoordinate(this.latitude, 2, 'N', 'S');
    const lon = formatCoordinate(this.longitude, 3, 'E', 'W');
    const knots = (this.speedKmh * KNOTS_PER_KMH).toFixed(2);
    return sentence(`GPRMC,${time},A,${lat},${lon},${knots},${this.course.toFixed(2)},${date},,,A`);
  }
}
