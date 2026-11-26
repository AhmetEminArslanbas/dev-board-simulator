import { Part, PartState, Pin, t } from '@sim/core';
import { warnLedReverse } from './diagnostics';
import { DiodeElement } from './led';

export type RgbCommon = 'cathode' | 'anode';

const SERIES_RESISTANCE = 10;
const NOMINAL_CURRENT = 0.02;
const WARN_CURRENT = 0.03;
const BURN_CURRENT = 0.1;

interface Channel {
  key: 'red' | 'green' | 'blue';
  label: () => string;
  diode: DiodeElement;
  lastCurrent: number;
  lastChange: number;
  chargeInWindow: number;
}

const CHANNELS: { key: Channel['key']; label: () => string; pin: string; forwardVoltage: number }[] = [
  { key: 'red', label: () => t('kırmızı', 'red'), pin: 'R', forwardVoltage: 1.8 },
  { key: 'green', label: () => t('yeşil', 'green'), pin: 'G', forwardVoltage: 3.0 },
  { key: 'blue', label: () => t('mavi', 'blue'), pin: 'B', forwardVoltage: 3.0 },
];

const resistorHint = () =>
  t(
    'Her renk pinine ayrı seri direnç koy: R = (5 V − Vf) / 0,015 A ≈ 220 Ω (kırmızı), 150 Ω (yeşil/mavi). ' +
      'Tek direnci ortak uca (COM) koymak renkleri birbirine bağımlı yapar.',
    'Place a separate current-limiting resistor on each color pin: R = (5 V − Vf) / 0.015 A ≈ 220 Ω (red), 150 Ω (green/blue). ' +
      'Using a single resistor on COM makes the colors affect each other.',
  );

/** 4-pin RGB LED (three diodes sharing COM). Brightness per channel is the PWM-averaged current / 20 mA. */
export class RgbLed extends Part {
  private readonly channels: Channel[];
  private windowStart = 0;

  constructor(
    id: string,
    readonly common: RgbCommon = 'cathode',
  ) {
    super(id, 'rgb-led');
    const pins: Record<string, Pin> = {};
    for (const name of ['R', 'COM', 'G', 'B']) pins[name] = this.addPin(name);
    this.channels = CHANNELS.map((c) => {
      const [anode, cathode] = common === 'cathode' ? [pins[c.pin], pins.COM] : [pins.COM, pins[c.pin]];
      const channel: Channel = {
        key: c.key,
        label: c.label,
        diode: this.addElement(new DiodeElement(anode, cathode, c.forwardVoltage, SERIES_RESISTANCE)),
        lastCurrent: 0,
        lastChange: 0,
        chargeInWindow: 0,
      };
      channel.diode.onSolved = () => this.onCurrentChange(channel);
      return channel;
    });
  }

  /** Average brightness (0..1) per channel since the previous call — captures PWM dimming. */
  getState(): PartState {
    const now = this.sim.now;
    const span = now - this.windowStart;
    const state: PartState = { common: this.common };
    for (const ch of this.channels) {
      const charge = ch.chargeInWindow + ch.lastCurrent * (now - ch.lastChange);
      const avg = span > 0 ? charge / span : ch.lastCurrent;
      state[ch.key] = Math.min(1, avg / NOMINAL_CURRENT);
      state[`${ch.key}Burned`] = ch.diode.burned;
      ch.lastChange = now;
      ch.chargeInWindow = 0;
    }
    this.windowStart = now;
    return state;
  }

  private onCurrentChange(ch: Channel): void {
    const now = this.sim.now;
    const current = ch.diode.current;
    ch.chargeInWindow += ch.lastCurrent * (now - ch.lastChange);
    ch.lastChange = now;
    ch.lastCurrent = current;
    const name = t(`${this.id}: RGB LED ${ch.label()} kanalı`, `${this.id}: RGB LED ${ch.label()} channel`);
    if (current > BURN_CURRENT) {
      ch.diode.burned = true;
      ch.diode.conducting = false;
      ch.lastCurrent = 0;
      this.sim.circuit.warn(
        `${this.id}:${ch.key}:burned`,
        t(`${name} yandı (${(current * 1000).toFixed(0)} mA).`, `${name} burned out (${(current * 1000).toFixed(0)} mA).`),
        'error',
        {
          partId: this.id,
          hint: `${resistorHint()} ${t("Yanan LED'i silip yenisini koy (Durdur → seç → Del).", 'Delete the burned LED and place a new one (Stop → select → Del).')}`,
        },
      );
      this.sim.circuit.markElementDirty(ch.diode);
    } else if (current > WARN_CURRENT) {
      this.sim.circuit.warn(
        `${this.id}:${ch.key}:overcurrent`,
        t(
          `${name} ${(current * 1000).toFixed(0)} mA çekiyor (önerilen ≤20 mA), uzun sürede bozulur.`,
          `${name} is drawing ${(current * 1000).toFixed(0)} mA (≤20 mA recommended) and will degrade over time.`,
        ),
        'warning',
        { partId: this.id, hint: resistorHint() },
      );
    }
    const reverse = ch.diode.cathode.voltage - ch.diode.anode.voltage;
    warnLedReverse(this, `${this.id}:${ch.key}`, name, reverse);
    if (reverse > 2) {
      this.sim.circuit.warn(
        `${this.id}:${ch.key}:reversed`,
        t(
          `${name} ters yönde ${reverse.toFixed(1)} V görüyor; ortak uç türü yanlış olabilir.`,
          `${name} sees ${reverse.toFixed(1)} V in reverse; the common pin type may be wrong.`,
        ),
        'info',
        {
          partId: this.id,
          hint:
            this.common === 'cathode'
              ? t(
                  'Ortak katot LED\'in COM ucu GND\'ye gider. COM 5V\'a bağlıysa parçanın "Ortak uç" özelliğini Anot yap.',
                  'A common-cathode LED\'s COM pin goes to GND. If COM is wired to 5V, set the "Common" property to Anode.',
                )
              : t(
                  'Ortak anot LED\'in COM ucu 5V\'a gider (renkler LOW ile yanar). COM GND\'ye bağlıysa "Ortak uç" özelliğini Katot yap.',
                  'A common-anode LED\'s COM pin goes to 5V (colors light on LOW). If COM is wired to GND, set the "Common" property to Cathode.',
                ),
        },
      );
    }
  }
}
