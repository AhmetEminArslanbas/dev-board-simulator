import { useEffect, useRef, useState } from 'react';
import { t } from '@sim/core';
import type { StateBus } from '../sim/state-bus';
import type { StateFrame } from '../sim/protocol';
import type { ProbeStore } from './probe-store';
import { lastEdge, type Trace } from './waveform';
import { describePin } from '../canvas/pin-info';
import '../canvas/panels.css';

const TIMEBASES_MS = [0.1, 1, 5, 20, 100, 1000];
const WIDTH = 260;
const HEIGHT = 110;

interface Props {
  pin: string;
  partType: string;
  bus: StateBus;
  store: ProbeStore;
  onClose(): void;
}

interface Stats {
  avg: number;
  min: number;
  max: number;
  freq: number | null;
  duty: number | null;
}

/** Zero-order-hold value of the trace at time t (index of the last sample at or before t). */
function indexAt(trace: Trace, t: number): number {
  let lo = 0;
  let hi = trace.times.length - 1;
  if (hi < 0 || trace.times[0] > t) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (trace.times[mid] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function windowStats(trace: Trace, from: number, to: number): Stats | null {
  let i = indexAt(trace, from);
  if (i < 0) i = 0;
  let sum = 0;
  let high = 0;
  let span = 0;
  let min = Infinity;
  let max = -Infinity;
  const rises: number[] = [];
  for (; i < trace.times.length && trace.times[i] < to; i++) {
    const a = Math.max(trace.times[i], from);
    const b = Math.min(i + 1 < trace.times.length ? trace.times[i + 1] : to, to);
    const v = trace.volts[i];
    if (b <= a || Number.isNaN(v)) continue;
    sum += v * (b - a);
    span += b - a;
    if (trace.levels[i] === 1) high += b - a;
    min = Math.min(min, v);
    max = Math.max(max, v);
    if (i > 0 && trace.levels[i] === 1 && trace.levels[i - 1] === 0 && trace.times[i] >= from) rises.push(trace.times[i]);
  }
  if (span === 0) return null;
  const switching = rises.length >= 2;
  return {
    avg: sum / span,
    min,
    max,
    freq: switching ? ((rises.length - 1) * 1e9) / (rises[rises.length - 1] - rises[0]) : null,
    duty: switching || max - min > 0.5 ? high / span : null,
  };
}

const fmtV = (v: number) => (Number.isNaN(v) ? t('— (yüzer)', '— (floating)') : `${v.toFixed(v < 10 ? 3 : 2)} V`);
const fmtA = (a: number) => {
  const abs = Math.abs(a);
  if (abs < 1e-6) return '0 mA';
  if (abs < 1e-3) return `${(a * 1e6).toFixed(1)} µA`;
  if (abs >= 1) return `${a.toFixed(2)} A`;
  return `${(a * 1e3).toFixed(abs < 0.01 ? 2 : 1)} mA`;
};
const fmtHz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(2)} kHz` : `${f.toFixed(f < 10 ? 2 : 1)} Hz`);

export function PinMeter({ pin, partType, bus, store, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [meter, setMeter] = useState<StateFrame['meter']>(null);
  const [timebase, setTimebase] = useState(20);
  const [stats, setStats] = useState<Stats | null>(null);
  const info = describePin(partType, pin.slice(pin.indexOf('.') + 1));

  useEffect(
    () =>
      bus.subscribe((frame) => {
        if (frame.meter?.ref === pin) setMeter(frame.meter);
        const trace = store.traces.get(pin);
        const ctx = canvas.current?.getContext('2d');
        if (!ctx) return;
        const w = timebase * 1e6;
        const now = store.now;
        // Trigger on the last rising edge that still leaves a full screen to show, so PWM stands still.
        const edge = trace ? lastEdge(trace, 'rising', now - 3 * w, now - w) : null;
        const from = edge ?? now - w;
        const to = from + w;
        draw(ctx, trace, from, to);
        setStats(trace ? windowStats(trace, from, to) : null);
      }),
    [bus, store, pin, timebase],
  );

  const pwm = stats !== null && stats.freq !== null;
  const state = !meter ? t('ölçülüyor…', 'measuring…') : Number.isNaN(meter.volts) ? t('yüzer (bağlı değil / hi-Z)', 'floating (unconnected / hi-Z)') : meter.driven ? t('sürülüyor (çıkış)', 'driven (output)') : t('giriş / pasif', 'input / passive');
  return (
    <div className="pin-meter" onPointerDown={(e) => e.stopPropagation()}>
      <button className="pp-close" title={t('Kapat (Esc)', 'Close (Esc)')} onClick={onClose}>
        ×
      </button>
      <div className="pm-title">
        <b>{pin}</b> <span className="muted">{info.title}</span>
      </div>
      <div className="pm-desc muted">{info.desc}</div>
      <div className="pm-readings">
        <div title={pwm ? t('Sinyal anahtarlanıyor: multimetre gibi ortalama gösteriliyor', 'Switching signal: showing average like a multimeter') : t('Anlık değer', 'Instantaneous value')}>
          <span className="muted">{pwm ? t('Voltaj (ortalama)', 'Voltage (avg)') : t('Voltaj', 'Voltage')}</span>
          <b>{pwm ? fmtV(stats!.avg) : meter ? fmtV(meter.volts) : '…'}</b>
        </div>
        {meter?.line !== undefined ? (
          <div>
            <span className="muted">{t('Hat akımı', 'Rail current')}</span>
            <b title={t('Bu sıraya/raya bağlı kaynakların (kart 5V/GND, pil, çıkış pini) verdiği toplam akım', 'Total current supplied by sources on this strip/rail (5V/GND, battery, output pin)')}>
              {fmtA(Math.abs(meter.line))}
              {Math.abs(meter.line) >= 1e-6 && <small className="muted"> {meter.line > 0 ? t('→ yüklere gidiyor', '→ to loads') : t('← kaynağa dönüyor', '← returning to source')}</small>}
            </b>
          </div>
        ) : (
          <div>
            <span className="muted">{t('Akım', 'Current')}</span>
            <b title={t("Pinden parçanın dışına (devreye) akan akım. Modüllerin kendi tüketimi datasheet'teki tipik değerdir.", 'Current flowing out of the pin into the circuit. Module quiescent draw uses typical datasheet values.')}>
              {meter ? fmtA(Math.abs(meter.amps)) : '…'}
              {meter && Math.abs(meter.amps) >= 1e-6 && <small className="muted"> {meter.amps > 0 ? t('↑ pinden çıkıyor', '↑ sourcing') : t('↓ pine giriyor', '↓ sinking')}</small>}
            </b>
          </div>
        )}
      </div>
      <div className="pm-state muted">{t('Durum:', 'State:')} {state}</div>
      <canvas ref={canvas} width={WIDTH} height={HEIGHT} className="pm-scope" />
      <div className="pm-scope-bar">
        <select value={timebase} onChange={(e) => setTimebase(Number(e.target.value))} title={t('Ekran genişliği', 'Timebase')}>
          {TIMEBASES_MS.map((tb) => (
            <option key={tb} value={tb}>
              {tb < 1 ? `${tb * 1000} µs` : `${tb} ms`} {t('/ ekran', '/ screen')}
            </option>
          ))}
        </select>
        {stats && (
          <span className="muted">
            {t('ort', 'avg')} {stats.avg.toFixed(2)} V{stats.freq !== null && ` · ${fmtHz(stats.freq)}`}
            {stats.duty !== null && t(` · %${Math.round(stats.duty * 100)} HIGH`, ` · ${Math.round(stats.duty * 100)}% HIGH`)}
          </span>
        )}
      </div>
    </div>
  );
}

function draw(ctx: CanvasRenderingContext2D, trace: Trace | undefined, from: number, to: number): void {
  ctx.fillStyle = '#0d1a12';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  let vmax = 5.5;
  if (trace) for (let i = Math.max(0, indexAt(trace, from)); i < trace.times.length && trace.times[i] < to; i++) if (trace.volts[i] > vmax) vmax = trace.volts[i] * 1.1;
  const y = (v: number) => HEIGHT - 6 - (v / vmax) * (HEIGHT - 12);
  const x = (t: number) => ((t - from) / (to - from)) * WIDTH;
  ctx.strokeStyle = '#1f3b2a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 10; i++) {
    ctx.moveTo((i * WIDTH) / 10 + 0.5, 0);
    ctx.lineTo((i * WIDTH) / 10 + 0.5, HEIGHT);
  }
  for (const v of [0, 3.3, 5]) {
    if (v > vmax) continue;
    ctx.moveTo(0, Math.round(y(v)) + 0.5);
    ctx.lineTo(WIDTH, Math.round(y(v)) + 0.5);
  }
  ctx.stroke();
  ctx.fillStyle = '#5f8a6e';
  ctx.font = '9px Segoe UI';
  ctx.fillText('5V', 2, y(5) - 2);
  ctx.fillText('3.3V', 2, y(3.3) - 2);
  if (!trace || trace.times.length === 0) return;
  ctx.strokeStyle = '#4cff7a';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  let pen = false;
  const start = Math.max(0, indexAt(trace, from));
  for (let i = start; i < trace.times.length && trace.times[i] < to; i++) {
    const v = trace.volts[i];
    const x0 = Math.max(0, x(trace.times[i]));
    const x1 = Math.min(WIDTH, i + 1 < trace.times.length ? x(trace.times[i + 1]) : WIDTH);
    if (Number.isNaN(v)) {
      pen = false;
      continue;
    }
    if (pen) ctx.lineTo(x0, y(v));
    else ctx.moveTo(x0, y(v));
    ctx.lineTo(x1, y(v));
    pen = true;
  }
  ctx.stroke();
}
