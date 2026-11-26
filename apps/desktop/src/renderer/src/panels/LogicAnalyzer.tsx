import { useEffect, useRef, useState } from 'react';
import { t } from '@sim/core';
import type { StateBus } from '../sim/state-bus';
import type { ProbeStore } from './probe-store';
import { Annotation, decodeI2c, decodeUart } from './bus-decode';
import { Trace, TriggerEdge, formatHz, formatNs, lastEdge, levelAt, voltAt, voltStats, waveStats } from './waveform';

/** Full-screen time spans (10 divisions each). */
const SPANS = [1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6, 2e6, 5e6, 1e7, 2e7, 5e7, 1e8, 2e8, 5e8, 1e9, 2e9, 5e9];
const MIN_SPAN = 1e3;
const MAX_SPAN = 1e10;
const ROW_LOGIC = 34;
const ROW_ANALOG = 86;
const AXIS_H = 18;
const V_MAX = 5.5;
const TRIGGER_POS = 0.5; // trigger point at the middle: equal pre- and post-trigger history
const COLORS = ['#5cd08d', '#5aa9f0', '#f0b75a', '#c38ff0', '#f07a7a', '#4fd6d6', '#d6d64f', '#f08fc8'];

type ViewMode = 'logic' | 'analog';
type TriggerMode = 'auto' | 'normal' | 'single';
type ScopeState = 'run' | 'trig' | 'wait' | 'stop';

interface Props {
  bus: StateBus;
  store: ProbeStore;
  /** Pins the user can probe ("part.pin"). */
  options: string[];
  channels: string[];
  onChannelsChange(channels: string[]): void;
}

/** First index with times[i] > t. */
function indexAfter(times: number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type DecodeMode = 'none' | 'i2c' | 'uart9600' | 'uart115200';

function sliceTrace(trace: Trace, t0: number, t1: number): Trace {
  const from = Math.max(0, indexAfter(trace.times, t0) - 1);
  const to = indexAfter(trace.times, t1);
  return { times: trace.times.slice(from, to), levels: trace.levels.slice(from, to), volts: trace.volts.slice(from, to) };
}

const spanLabel = (ns: number) => formatNs(ns / 10).replace(/\.?0+ /, ' ');

export function LogicAnalyzer({ bus, store, options, channels, onChannelsChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<ViewMode>('logic');
  const [span, setSpan] = useState(1e8);
  const [trigChannel, setTrigChannel] = useState('');
  const [trigEdge, setTrigEdge] = useState<TriggerEdge>('rising');
  const [trigMode, setTrigMode] = useState<TriggerMode>('auto');
  const [stoppedEnd, setStoppedEnd] = useState<number | null>(null);
  const [cursors, setCursors] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [adding, setAdding] = useState('');
  const [decode, setDecode] = useState<DecodeMode>('none');
  const [, rerender] = useState(0);
  const lastTriggeredEnd = useRef<number | null>(null);
  const armedAt = useRef(0);
  const scopeState = useRef<ScopeState>('run');
  const view = useRef({ t0: 0, t1: 1, trigTime: null as number | null });
  const drag = useRef<{ x: number; end: number; moved: boolean } | null>(null);

  const rowH = mode === 'analog' ? ROW_ANALOG : ROW_LOGIC;
  if (trigChannel && !channels.includes(trigChannel)) setTrigChannel('');

  /** Where the screen's right edge is, honouring the trigger. */
  const computeView = () => {
    const now = store.now;
    if (stoppedEnd !== null) {
      scopeState.current = 'stop';
      return { t1: stoppedEnd, trigTime: lastTriggeredEnd.current !== null ? stoppedEnd - span * (1 - TRIGGER_POS) : null };
    }
    const trace = trigChannel ? store.traces.get(trigChannel) : undefined;
    if (!trace) {
      scopeState.current = 'run';
      return { t1: now, trigTime: null };
    }
    const post = span * (1 - TRIGGER_POS);
    // Auto mode free-runs when no edge came recently; normal/single wait as long as it takes.
    const from = trigMode === 'auto' ? now - post - Math.max(4 * span, 2e8) : trigMode === 'single' ? armedAt.current : -Infinity;
    const edge = lastEdge(trace, trigEdge, from, now - post);
    if (edge !== null) {
      const t1 = edge + post;
      lastTriggeredEnd.current = t1;
      scopeState.current = 'trig';
      if (trigMode === 'single') queueMicrotask(() => setStoppedEnd(t1));
      return { t1, trigTime: edge };
    }
    if (trigMode === 'auto') {
      scopeState.current = 'run';
      return { t1: now, trigTime: null };
    }
    scopeState.current = 'wait';
    const held = trigMode === 'normal' ? lastTriggeredEnd.current : null;
    return held !== null ? { t1: held, trigTime: held - post } : { t1: now, trigTime: null };
  };

  const draw = () => {
    const c = canvas.current;
    if (!c) return;
    const { t1, trigTime } = computeView();
    const t0 = t1 - span;
    view.current = { t0, t1, trigTime };
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = channels.length * rowH + AXIS_H;
    if (c.width !== w * dpr || c.height !== h * dpr) {
      c.width = w * dpr;
      c.height = h * dpr;
      c.style.height = `${h}px`;
    }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const x = (t: number) => ((t - t0) / span) * w;
    const origin = trigTime ?? t1;

    // Grid: 10 time divisions, labelled relative to the trigger (or to "now").
    g.font = '10px Consolas, monospace';
    for (let i = 0; i <= 10; i++) {
      const gx = (i / 10) * w;
      g.strokeStyle = i === 5 ? '#3a3e49' : '#2a2d36';
      g.beginPath();
      g.moveTo(gx, 0);
      g.lineTo(gx, h - AXIS_H);
      g.stroke();
      if (i % 2 === 0 && i < 10) {
        g.fillStyle = '#7d8390';
        g.fillText(formatNs(t0 + (i / 10) * span - origin), gx + 2, h - 5);
      }
    }

    channels.forEach((ref, row) => {
      const trace = store.traces.get(ref);
      const top = row * rowH;
      const color = COLORS[row % COLORS.length];
      g.strokeStyle = '#24272f';
      g.beginPath();
      g.moveTo(0, top + rowH - 0.5);
      g.lineTo(w, top + rowH - 0.5);
      g.stroke();
      if (mode === 'analog') drawAnalogGrid(g, w, top);
      if (!trace?.times.length) return;
      if (decode !== 'none') drawAnnotations(g, annotate(ref, row, t0, t1), t0, t1, x, top);
      g.strokeStyle = color;
      g.lineWidth = 1.5;
      if (mode === 'analog') drawAnalog(g, trace, t0, t1, x, top);
      else drawLogic(g, trace, t0, t1, x, top);
      g.lineWidth = 1;
    });

    if (trigTime !== null) {
      const tx = x(trigTime);
      g.strokeStyle = '#ff9f43';
      g.setLineDash([4, 3]);
      g.beginPath();
      g.moveTo(tx, 0);
      g.lineTo(tx, h - AXIS_H);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#ff9f43';
      g.fillText(trigEdge === 'rising' ? 'T↑' : 'T↓', tx + 3, 10);
    }
    for (const [key, color] of [['a', '#4fd6ff'], ['b', '#ff6bd6']] as const) {
      const t = cursors[key];
      if (t === null || t < t0 || t > t1) continue;
      g.strokeStyle = color;
      g.beginPath();
      g.moveTo(x(t), 0);
      g.lineTo(x(t), h - AXIS_H);
      g.stroke();
      g.fillStyle = color;
      g.fillText(key.toUpperCase(), x(t) + 3, h - AXIS_H - 4);
    }
    if (hoverX !== null) {
      g.strokeStyle = '#ffffff60';
      g.beginPath();
      g.moveTo(hoverX, 0);
      g.lineTo(hoverX, h - AXIS_H);
      g.stroke();
    }
  };

  /** I2C uses channel 1 = SDA and channel 2 = SCL (annotations on the SDA row); UART decodes every channel. */
  const annotate = (ref: string, row: number, t0: number, t1: number): Annotation[] => {
    if (decode === 'i2c') {
      const sda = store.traces.get(channels[0]);
      const scl = store.traces.get(channels[1]);
      if (row !== 0 || !sda || !scl) return [];
      return decodeI2c(sliceTrace(sda, t0, t1), sliceTrace(scl, t0, t1));
    }
    const trace = store.traces.get(ref);
    return trace ? decodeUart(sliceTrace(trace, t0, t1), decode === 'uart9600' ? 9600 : 115200) : [];
  };

  const drawAnnotations = (
    g: CanvasRenderingContext2D,
    notes: Annotation[],
    t0: number,
    t1: number,
    x: (t: number) => number,
    top: number,
  ) => {
    g.font = '10px Consolas, monospace';
    for (const n of notes) {
      if (n.t1 < t0 || n.t0 > t1) continue;
      const x0 = x(n.t0);
      const wide = x(n.t1) - x0;
      g.fillStyle = n.error ? '#ff5d5d' : '#d9dce3';
      if (wide > 0) {
        g.strokeStyle = n.error ? '#ff5d5d' : '#6b7280';
        g.strokeRect(x0, top + 0.5, wide, 10);
      }
      g.fillText(n.text, x0 + 2, top + 9, Math.max(wide - 4, 14));
    }
  };

  const drawAnalogGrid = (g: CanvasRenderingContext2D, w: number, top: number) => {
    g.fillStyle = '#5d6370';
    for (const v of [0, 2.5, 5]) {
      const y = top + 4 + (1 - v / V_MAX) * (rowH - 10);
      g.strokeStyle = '#262931';
      g.setLineDash([2, 4]);
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
      g.setLineDash([]);
      g.fillText(`${v}V`, w - 26, y - 2);
    }
  };

  const drawAnalog = (
    g: CanvasRenderingContext2D,
    trace: Trace,
    t0: number,
    t1: number,
    x: (t: number) => number,
    top: number,
  ) => {
    const yOf = (v: number) => top + 4 + (1 - Math.max(0, Math.min(V_MAX, v)) / V_MAX) * (rowH - 10);
    let v = voltAt(trace, t0);
    let px = x(t0);
    g.beginPath();
    const point = (nx: number, nv: number) => {
      // Floating (NaN) stretches are left as gaps.
      if (!Number.isNaN(v)) {
        g.lineTo(nx, yOf(v));
        if (!Number.isNaN(nv)) g.lineTo(nx, yOf(nv));
      } else if (!Number.isNaN(nv)) g.moveTo(nx, yOf(nv));
    };
    if (!Number.isNaN(v)) g.moveTo(px, yOf(v));
    let lastPx = -1;
    for (let i = indexAfter(trace.times, t0); i < trace.times.length && trace.times[i] <= t1; i++) {
      const ex = x(trace.times[i]);
      const nv = trace.volts[i];
      if (Math.floor(ex) === lastPx) {
        // Several changes inside one pixel: draw them as a vertical band.
        if (!Number.isNaN(nv) && !Number.isNaN(v)) g.lineTo(ex, yOf(nv));
        v = nv;
        continue;
      }
      lastPx = Math.floor(ex);
      point(ex, nv);
      v = nv;
      px = ex;
    }
    if (!Number.isNaN(v)) g.lineTo(x(t1), yOf(v));
    g.stroke();
  };

  const drawLogic = (
    g: CanvasRenderingContext2D,
    trace: Trace,
    t0: number,
    t1: number,
    x: (t: number) => number,
    top: number,
  ) => {
    const yHigh = top + 8;
    const yLow = top + rowH - 8;
    const yOf = (level: number) => (level === 1 ? yHigh : level === 0 ? yLow : (yHigh + yLow) / 2);
    let level = levelAt(trace, t0);
    g.beginPath();
    g.moveTo(x(t0), yOf(level));
    let lastPx = -1;
    for (let i = indexAfter(trace.times, t0); i < trace.times.length && trace.times[i] <= t1; i++) {
      const next = trace.levels[i];
      if (next === level) continue;
      const ex = x(trace.times[i]);
      if (Math.floor(ex) === lastPx) {
        level = next;
        continue;
      }
      lastPx = Math.floor(ex);
      g.lineTo(ex, yOf(level));
      g.lineTo(ex, yOf(next));
      level = next;
    }
    g.lineTo(x(t1), yOf(level));
    g.stroke();
  };

  // The store collects samples; repaint every frame, refresh the HTML readouts a few times per second.
  useEffect(() => {
    let lastRender = 0;
    return bus.subscribe(() => {
      const wall = performance.now();
      if (wall - lastRender > 250) {
        lastRender = wall;
        rerender((n) => n + 1);
      } else draw();
    });
  });
  useEffect(draw);

  const timeAtX = (px: number) => view.current.t0 + (px / (canvas.current?.clientWidth || 1)) * span;

  const onWheel = (e: React.WheelEvent) => {
    const c = canvas.current;
    if (!c) return;
    const factor = e.deltaY > 0 ? 1.25 : 0.8;
    const next = Math.min(MAX_SPAN, Math.max(MIN_SPAN, span * factor));
    if (stoppedEnd !== null) {
      // Keep the time under the mouse in place while zooming a stopped capture.
      const fx = e.nativeEvent.offsetX / c.clientWidth;
      const tm = timeAtX(e.nativeEvent.offsetX);
      setStoppedEnd(tm + (1 - fx) * next);
    }
    setSpan(next);
  };

  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    drag.current = { x: e.nativeEvent.offsetX, end: view.current.t1, moved: false };
  };

  const onMouseMove = (e: React.MouseEvent) => {
    setHoverX(e.nativeEvent.offsetX);
    const d = drag.current;
    if (!d || !canvas.current) return;
    const dx = e.nativeEvent.offsetX - d.x;
    if (Math.abs(dx) > 3) d.moved = true;
    // Dragging pans through history; that implies stopping the live view.
    if (d.moved) setStoppedEnd(d.end - (dx / canvas.current.clientWidth) * span);
  };

  const onMouseUp = (e: React.MouseEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved) return;
    const t = timeAtX(e.nativeEvent.offsetX);
    setCursors((c) => (e.shiftKey ? { ...c, b: t } : { ...c, a: t }));
  };

  const runStop = () => {
    if (stoppedEnd === null) setStoppedEnd(view.current.t1);
    else {
      armedAt.current = store.now;
      setStoppedEnd(null);
    }
  };

  const single = () => {
    setTrigMode('single');
    armedAt.current = store.now;
    lastTriggeredEnd.current = null;
    setStoppedEnd(null);
  };

  const { t0, t1, trigTime } = view.current;
  const hoverTime = hoverX !== null ? timeAtX(hoverX) : null;
  const free = options.filter((o) => !channels.includes(o));
  const delta = cursors.a !== null && cursors.b !== null ? Math.abs(cursors.b - cursors.a) : null;
  const state = scopeState.current;
  const stateLabel = { run: trigChannel ? 'AUTO' : t('CANLI', 'LIVE'), trig: "TRIG'D", wait: t('TETİK BEKLENİYOR', 'WAITING'), stop: t('DURDU', 'STOPPED') }[state];
  const spanOptions = SPANS.includes(span) ? SPANS : [...SPANS, span].sort((a, b) => a - b);

  return (
    <div className="analyzer">
      <div className="analyzer-toolbar">
        <select value={adding} onChange={(e) => setAdding(e.target.value)}>
          <option value="">{t('Kanal ekle…', 'Add channel…')}</option>
          {free.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <button
          disabled={!adding}
          onClick={() => {
            onChannelsChange([...channels, adding]);
            setAdding('');
          }}
        >
          {t('+ Ekle', '+ Add')}
        </button>
        <span className="analyzer-sep" />
        <button className={mode === 'logic' ? 'active' : ''} onClick={() => setMode('logic')} title={t('0/1 lojik seviyeler', '0/1 logic levels')}>
          {t('Lojik', 'Logic')}
        </button>
        <button className={mode === 'analog' ? 'active' : ''} onClick={() => setMode('analog')} title={t('Gerçek gerilim (0–5 V)', 'Actual voltage (0–5 V)')}>
          Analog V
        </button>
        <span className="analyzer-sep" />
        <span className="muted">{t('Zaman/böl.', 'Time/div')}</span>
        <select value={span} onChange={(e) => setSpan(Number(e.target.value))} title={t('Tekerlek: yakınlaştır/uzaklaştır', 'Scroll wheel: zoom in/out')}>
          {spanOptions.map((s) => (
            <option key={s} value={s}>
              {spanLabel(s)}
            </option>
          ))}
        </select>
        <span className="analyzer-sep" />
        <span className="muted">{t('Tetik', 'Trigger')}</span>
        <select value={trigChannel} onChange={(e) => setTrigChannel(e.target.value)}>
          <option value="">{t('Yok', 'None')}</option>
          {channels.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button
          disabled={!trigChannel}
          onClick={() => setTrigEdge((e) => (e === 'rising' ? 'falling' : 'rising'))}
          title={t('Tetik kenarı', 'Trigger edge')}
        >
          {trigEdge === 'rising' ? t('↑ Yükselen', '↑ Rising') : t('↓ Düşen', '↓ Falling')}
        </button>
        <select disabled={!trigChannel} value={trigMode} onChange={(e) => setTrigMode(e.target.value as TriggerMode)}>
          <option value="auto">Auto</option>
          <option value="normal">Normal</option>
          <option value="single">{t('Tek', 'Single')}</option>
        </select>
        <span className="analyzer-sep" />
        <select value={decode} onChange={(e) => setDecode(e.target.value as DecodeMode)} title={t('Protokol çözümü: I2C için 1. kanal SDA, 2. kanal SCL', 'Protocol decode: for I2C, ch 1 = SDA, ch 2 = SCL')}>
          <option value="none">{t('Çözüm yok', 'No decode')}</option>
          <option value="i2c">I2C (SDA, SCL)</option>
          <option value="uart9600">UART 9600</option>
          <option value="uart115200">UART 115200</option>
        </select>
        <span className="analyzer-sep" />
        <button className={stoppedEnd === null ? 'run' : 'stop'} onClick={runStop} title={t('Görüntüyü dondur / sürdür (simülasyon sürer)', 'Freeze / resume display (simulation keeps running)')}>
          {stoppedEnd === null ? t('■ Durdur', '■ Stop') : t('▶ Çalıştır', '▶ Run')}
        </button>
        <button disabled={!trigChannel} onClick={single} title={t('Bir sonraki tetikte yakala ve dur', 'Capture on next trigger and stop')}>
          {t('Tek çekim', 'Single')}
        </button>
        <button onClick={() => store.clear()}>{t('Temizle', 'Clear')}</button>
        <span className={`scope-state ${state}`}>{stateLabel}</span>
      </div>
      <div className="analyzer-readout muted">
        {hoverTime !== null && <span>{t('imleç', 'cursor')} {formatNs(hoverTime - (trigTime ?? t1))}</span>}
        {cursors.a !== null && <span className="cur-a">A {formatNs(cursors.a - (trigTime ?? t1))}</span>}
        {cursors.b !== null && <span className="cur-b">B {formatNs(cursors.b - (trigTime ?? t1))}</span>}
        {delta !== null && delta > 0 && (
          <span>
            ΔT {formatNs(delta)} · 1/ΔT {formatHz(1e9 / delta)}
          </span>
        )}
        {(cursors.a !== null || cursors.b !== null) && (
          <button className="link" onClick={() => setCursors({ a: null, b: null })}>
            {t('imleçleri sil', 'clear cursors')}
          </button>
        )}
        <span className="analyzer-help">{t('Tık: imleç A · Shift+tık: B · Tekerlek: zoom · Sürükle: geçmişte gez', 'Click: cursor A · Shift+click: B · Wheel: zoom · Drag: pan')}</span>
      </div>
      <div className="analyzer-body">
        <div className="analyzer-labels">
          {channels.map((ref, row) => {
            const trace = store.traces.get(ref);
            const stats = trace ? waveStats(trace, t0, t1) : null;
            const volts = trace && mode === 'analog' ? voltStats(trace, t0, t1) : null;
            const hv = trace && hoverTime !== null ? voltAt(trace, hoverTime) : null;
            return (
              <div key={ref} className="analyzer-label" style={{ height: rowH, borderLeftColor: COLORS[row % COLORS.length] }}>
                <div className="analyzer-name">
                  {ref === trigChannel && <span className="trig-mark">T</span>}
                  {ref}
                  {hv !== null && <b> = {Number.isNaN(hv) ? 'Z' : `${hv.toFixed(2)} V`}</b>}
                  <button className="analyzer-remove" title={t('Kanalı kaldır', 'Remove channel')} onClick={() => onChannelsChange(channels.filter((c) => c !== ref))}>
                    ×
                  </button>
                </div>
                <div className="analyzer-stats">
                  {stats?.frequency ? formatHz(stats.frequency) : '—'} · {t(`görev %${((stats?.duty ?? 0) * 100).toFixed(1)}`, `duty ${((stats?.duty ?? 0) * 100).toFixed(1)}%`)}
                  {stats?.highWidth ? ` · H ${formatNs(stats.highWidth)}` : ''}
                  {mode === 'analog' && stats?.lowWidth ? ` · L ${formatNs(stats.lowWidth)}` : ''}
                </div>
                {volts && (
                  <div className="analyzer-stats">
                    min {volts.min.toFixed(2)} · max {volts.max.toFixed(2)} · {t('ort', 'avg')} {volts.avg.toFixed(2)} V
                  </div>
                )}
              </div>
            );
          })}
          {!channels.length && <div className="muted analyzer-empty">{t('İzlemek istediğin pinleri "Kanal ekle" ile seç.', 'Select pins to probe with "Add channel".')}</div>}
        </div>
        <canvas
          ref={canvas}
          className="analyzer-canvas"
          onWheel={onWheel}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => {
            setHoverX(null);
            drag.current = null;
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setCursors({ a: null, b: null });
          }}
        />
      </div>
    </div>
  );
}
