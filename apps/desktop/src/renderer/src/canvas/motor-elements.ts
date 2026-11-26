/** Drawings for motors and the RFID card (wokwi has no element with matching pins); they expose `pinInfo` like wokwi parts. */
import { t } from '@sim/core';
import { BoardElement, defineOnce, hole, ic, led, pcb, row, silk } from './module-art';

/** Plain element for the pinless RFID card: re-renders only when a value changed. */
abstract class DrawnElement extends HTMLElement {
  protected readonly root = this.attachShadow({ mode: 'open' });
  private values: Record<string, unknown> = {};

  protected set(key: string, value: unknown): void {
    if (this.values[key] === value) return;
    this.values[key] = value;
    if (this.isConnected) this.render();
  }

  protected get<T>(key: string, fallback: T): T {
    return (this.values[key] as T | undefined) ?? fallback;
  }

  connectedCallback(): void {
    this.render();
  }

  protected abstract render(): void;
}

const STEPPER_PINS = ['IN1', 'IN2', 'IN3', 'IN4', '-', '+'];
const PHASE_LABELS = ['A', 'B', 'C', 'D'];
const PHASE_COLORS = ['#ff9f1a', '#ff9f1a', '#ff9f1a', '#ff9f1a'];
const WIRE_COLORS = ['#e8590c', '#f783ac', '#fcc419', '#4dabf7', '#e03131'];

class Stepper28byjElement extends BoardElement {
  protected readonly size = { w: 156, h: 118 };
  protected readonly pins = row(STEPPER_PINS, 12, 12, 110);

  set angle(v: number) {
    this.put('angle', Math.round(v * 10) / 10);
  }

  set phases(v: number) {
    this.put('phases', v);
  }

  set caption(v: string) {
    this.put('caption', v);
  }

  protected body(): string {
    const angle = this.val('angle', 0);
    const phases = this.val('phases', 0);
    const rad = ((angle - 90) * Math.PI) / 180;
    const cx = 122;
    const cy = 46;
    const leds = PHASE_LABELS.map((l, i) => `${led(14 + i * 14, 12, PHASE_COLORS[i], (phases & (1 << i)) !== 0)}${silk(14 + i * 14 - 1.8, 22, l, 4.5)}`).join('');
    const slots = [0, 1, 2, 3, 4].map((i) => `<rect x="60" y="${31 + i * 3.8}" width="9" height="2.4" fill="#2b2b2b"/>`).join('');
    const wires = WIRE_COLORS.map((c, i) => `<path d="M72 ${33 + i * 3.8}C84 ${33 + i * 3.8} 86 ${40 + i * 2} 96 ${40 + i * 2}" fill="none" stroke="${c}" stroke-width="1.6"/>`).join('');
    return `${pcb(86, 116, '#1e5bb5')}${hole(5, 5)}${hole(81, 5)}
  ${leds}
  ${ic(10, 34, 38, 12, 'ULN2003A', 4.2)}
  <rect x="57" y="28" width="15" height="23" rx="1" fill="#efede4" stroke="#8d8a80" stroke-width=".6"/>${slots}
  <rect x="58" y="60" width="10" height="5" fill="#d9b44a"/><rect x="59" y="61" width="3.4" height="3" fill="#1c1c1c"/><rect x="64" y="61" width="3.4" height="3" fill="#1c1c1c"/>${silk(56, 72, 'PWR 5-12V', 4)}
  ${silk(8, 56, 'ULN2003', 6.5, 'font-weight="bold"')}${silk(8, 64, 'STEPPER DRIVER', 4.5)}
  ${wires}
  <rect x="90" y="41" width="64" height="9" rx="4" fill="url(#metalV)" stroke="#6b747d"/><circle cx="95" cy="45.5" r="2" fill="#1c1c1c"/><circle cx="149" cy="45.5" r="2" fill="#1c1c1c"/>
  <circle cx="${cx}" cy="${cy}" r="27" fill="url(#metal)" stroke="#6b747d" stroke-width="1.5"/>
  <circle cx="${cx}" cy="${cy}" r="21" fill="none" stroke="#fff" stroke-opacity=".5"/>
  <circle cx="${cx}" cy="${cy}" r="11" fill="#d9dde1" stroke="#7d868f"/>
  <line x1="${cx}" y1="${cy}" x2="${cx + Math.cos(rad) * 24}" y2="${cy + Math.sin(rad) * 24}" stroke="#d62828" stroke-width="3" stroke-linecap="round"/>
  <circle cx="${cx}" cy="${cy}" r="4" fill="#555"/>
  <text x="${cx}" y="${cy + 43}" font-size="7.5" fill="#fff" text-anchor="middle" font-family="Arial,sans-serif" stroke="#000" stroke-width=".6" style="paint-order:stroke">${this.val('caption', '')}</text>`;
  }
}

class DcMotorElement extends BoardElement {
  protected readonly size = { w: 80, h: 120 };
  protected readonly pins = row(['M+', 'M-'], 26, 28, 100, { style: 'none', down: true });

  set angle(v: number) {
    this.put('angle', Math.round(v));
  }

  set rpm(v: number) {
    this.put('rpm', Math.round(v));
  }

  protected body(): string {
    const angle = this.val('angle', 0);
    const rpm = this.val('rpm', 0);
    const rad = ((angle - 90) * Math.PI) / 180;
    const cx = 40;
    const cy = 46;
    const arrow = rpm > 0 ? '⟳' : rpm < 0 ? '⟲' : '';
    return `
  <path d="M26 72V98" stroke="#d62828" stroke-width="2.4"/><path d="M54 72V98" stroke="#222" stroke-width="2.4"/>
  <circle cx="26" cy="100" r="2.6" fill="#d9b44a"/><circle cx="54" cy="100" r="2.6" fill="#d9b44a"/>
  <rect x="22" y="64" width="8" height="10" fill="#d9b44a"/><rect x="50" y="64" width="8" height="10" fill="#d9b44a"/>
  <circle cx="${cx}" cy="${cy}" r="32" fill="url(#metal)" stroke="#6b747d" stroke-width="1.6"/>
  <circle cx="${cx}" cy="${cy}" r="25" fill="none" stroke="#fff" stroke-opacity=".5"/>
  <circle cx="${cx}" cy="${cy}" r="16" fill="#2b2b33" stroke="#111"/>
  <circle cx="${cx}" cy="${cy}" r="8" fill="url(#metal)" stroke="#555"/>
  <line x1="${cx}" y1="${cy}" x2="${cx + Math.cos(rad) * 13}" y2="${cy + Math.sin(rad) * 13}" stroke="#d62828" stroke-width="3" stroke-linecap="round"/>
  <circle cx="${cx}" cy="${cy}" r="2.5" fill="#333"/>
  <text x="${cx}" y="9" font-size="9" fill="#fff" text-anchor="middle" font-family="Arial,sans-serif" stroke="#000" stroke-width=".7" style="paint-order:stroke">${arrow} ${rpm} RPM</text>`;
  }
}

class RfidCardElement extends DrawnElement {
  readonly pinInfo: { name: string; x: number; y: number; signals: never[] }[] = [];

  get near(): boolean {
    return this.get('near', false);
  }

  set near(v: boolean) {
    this.set('near', v);
  }

  set uid(v: string) {
    this.set('uid', v);
  }

  protected render(): void {
    const near = this.near;
    this.root.innerHTML = `
<style>:host{display:inline-block;width:92px;height:60px;cursor:pointer}</style>
<svg width="92" height="60" viewBox="0 0 92 60" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif">
  <rect x="1" y="1" width="90" height="58" rx="6" fill="${near ? '#2e9b57' : '#8a8f98'}" stroke="#333"/>
  <rect x="8" y="10" width="16" height="12" rx="2" fill="#d4af37"/>
  <text x="46" y="22" font-size="7" fill="#fff" font-weight="bold">MIFARE 1K</text>
  <text x="8" y="40" font-size="8" fill="#fff" font-family="monospace">${this.get('uid', '')}</text>
  <text x="8" y="53" font-size="7" fill="#fff">${near ? t('okuyucuda (yakın)', 'on reader (near)') : t('uzakta - tıkla', 'away - click')}</text>
</svg>`;
  }
}

defineOnce('sim-stepper-28byj', Stepper28byjElement);
defineOnce('sim-dc-motor', DcMotorElement);
defineOnce('sim-rfid-card', RfidCardElement);
