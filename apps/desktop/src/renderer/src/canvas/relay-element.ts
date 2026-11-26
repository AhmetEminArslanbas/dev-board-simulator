/** 1-channel relay module drawing (wokwi has no element for it); exposes `pinInfo` like wokwi parts. */
import { t } from '@sim/core';
import { BoardElement, defineOnce, hole, ic, led, passive, pcb, row, silk, smd, terminal } from './module-art';
import type { PinSpec } from './module-art';

const PINS: PinSpec[] = [
  ...row(['GND', 'VCC', 'IN'], 12, 12, 96),
  ...row(['NC', 'COM', 'NO'], 90, 14, 92, { style: 'none', labelY: 70 }),
];

class RelayModuleElement extends BoardElement {
  protected readonly size = { w: 134, h: 104 };
  protected readonly pins = PINS;

  get on(): boolean {
    return this.val('on', false);
  }

  set on(value: boolean) {
    this.put('on', value);
  }

  protected body(): string {
    const on = this.on;
    return `${pcb(134, 102, '#1b3f86')}${hole(5, 5)}${hole(129, 5)}
  <rect x="26" y="6" width="68" height="46" rx="2" fill="#2c6cd8" stroke="#143a80" stroke-width="1"/>
  <text x="60" y="20" font-size="6" fill="#fff" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif">SRD-05VDC-SL-C</text>
  <text x="60" y="29" font-size="4.6" fill="#dbe6ff" text-anchor="middle" font-family="Arial,sans-serif">10A 250VAC  10A 30VDC</text>
  <text x="60" y="37" font-size="4.6" fill="#dbe6ff" text-anchor="middle" font-family="Arial,sans-serif">15A 120VAC  SONGLE</text>
  <text x="60" y="47" font-size="5" fill="${on ? '#9dffb4' : '#9fb4e6'}" text-anchor="middle" font-weight="bold" font-family="Arial,sans-serif">${on ? t('ÇEKTİ', 'ON') : t('BIRAKTI', 'OFF')}</text>
  ${ic(8, 12, 12, 8, 'PC817', 2.6)}${smd(10, 26, 6, 4, '#101010')}${passive(8, 34, 'r')}${passive(14, 34, 'c')}${passive(8, 40, 'r')}
  ${smd(100, 8, 8, 3.5, '#1c1c1c')}${led(104, 18, '#ff3030', this.val('powered', false))}${silk(111, 19.5, 'PWR', 4)}
  ${led(104, 30, '#37e86b', on)}${silk(111, 31.5, 'K1', 4)}
  ${terminal(90, 76, 3, 14, 20)}`;
  }
}

defineOnce('sim-relay-module', RelayModuleElement);
