import Editor, { OnMount } from '@monaco-editor/react';
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CompilerDiagnostic } from '@sim/compiler';
import { getLang, t, type Diagnostic, type PartInputAction } from '@sim/core';
import { changeLanguage } from './i18n-init';
import {
  ProjectDef,
  addPart,
  addWire,
  setAutoWires,
  boardFqbn,
  isBoardType,
  newProject,
  removePart,
  removeWire,
  rotatePart,
  renamePart,
  updatePart,
} from '@sim/project';
import { ESP32C3_DEVKIT, ESP32_DEVKIT } from '@sim/mcu-esp32/boards';
import type { ExampleInfo } from '../../shared/api';
import { CanvasApi, CircuitCanvas, Selection } from './canvas/CircuitCanvas';
import { ExamplePicker } from './canvas/ExamplePicker';
import { Palette } from './canvas/Palette';
import { PropertyPanel } from './canvas/PropertyPanel';
import { buzzerAudio } from './canvas/buzzer-audio';
import { monaco } from './editor/monaco-setup';
import { LogicAnalyzer } from './panels/LogicAnalyzer';
import { PinMeter } from './panels/PinMeter';
import { ProbeStore } from './panels/probe-store';
import { SerialMonitor } from './panels/SerialMonitor';
import { StampState, garbleText, stampLines } from './panels/serial-format';
import type { FromWorker, SpeedSetting, ToWorker } from './sim/protocol';
import { StateBus } from './sim/state-bus';
import SimWorker from './sim/sim.worker?worker';

type Status = 'idle' | 'compiling' | 'running' | 'paused';
type BottomTab = 'serial' | 'analyzer' | 'diagnostics' | 'build';

const POWER_PIN = /^(GND|AGND|5V|3\.3V|3V3|VBUS|VSYS|ADC_VREF|RUN|VIN|IOREF|AREF|RESET)/;

/** Signal pins of boards that have a wire attached: sensible default analyzer channels. */
function wiredSignalPins(project: ProjectDef): string[] {
  const boards = new Set(project.parts.filter((p) => isBoardType(p.type)).map((p) => p.id));
  const refs = project.wires.flatMap((w) => [w.from, w.to]);
  return [...new Set(refs.filter((r) => boards.has(r.split('.')[0]) && !POWER_PIN.test(r.slice(r.indexOf('.') + 1))))];
}

const BOARD_SIGNAL_PINS: Record<string, string[]> = {
  'arduino-uno': [...Array.from({ length: 14 }, (_, i) => String(i)), 'A0', 'A1', 'A2', 'A3', 'A4', 'A5'],
  'arduino-nano': [...Array.from({ length: 14 }, (_, i) => String(i)), 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'],
  'arduino-mega': [...Array.from({ length: 54 }, (_, i) => String(i)), ...Array.from({ length: 16 }, (_, i) => `A${i}`)],
  'pi-pico': Array.from({ length: 23 }, (_, i) => `GP${i}`).concat(['GP26', 'GP27', 'GP28']),
  'esp32-devkit': ESP32_DEVKIT.pins.filter((p) => p.gpio !== undefined).map((p) => p.name),
  'esp32-c3-devkit': ESP32C3_DEVKIT.pins.filter((p) => p.gpio !== undefined).map((p) => p.name),
};

const SPEEDS: { label: string; value: SpeedSetting }[] = [
  { label: '0.1×', value: 0.1 },
  { label: '0.5×', value: 0.5 },
  { label: t('1× (gerçek zaman)', '1× (real time)'), value: 1 },
  { label: '2×', value: 2 },
  { label: t('Azami', 'Max'), value: 'max' },
];

const MAX_SERIAL_CHARS = 200_000;
const LEVEL_ORDER: Record<Diagnostic['level'], number> = { error: 0, warning: 1, info: 2 };
const LEVEL_ICON: Record<Diagnostic['level'], string> = { error: '⛔', warning: '⚠️', info: 'ℹ️' };

/** Turns a board's forwarded web address into a link; the main process opens it in the default browser. */
function withLocalLinks(text: string): ReactNode {
  const parts = text.split(/(http:\/\/127\.0\.0\.1:\d+\/)/);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function App() {
  const [project, setProject] = useState<ProjectDef | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const [examples, setExamples] = useState<ExampleInfo[]>([]);
  const [activeBoard, setActiveBoard] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const [speed, setSpeed] = useState<SpeedSetting>(1);
  const [simTime, setSimTime] = useState(0);
  const [ratio, setRatio] = useState(0);
  /** Host URLs of ESP32 web servers (QEMU forwards each board's port 80 to a free local port). */
  const [webUrls, setWebUrls] = useState<string[]>([]);
  const [serial, setSerial] = useState<Record<string, string>>({});
  const [monitorBaud, setMonitorBaud] = useState(0); // 0 = follow the sketch
  const [sketchBauds, setSketchBauds] = useState<Record<string, number>>({});
  const [timestamps, setTimestamps] = useState(false);
  const serialPrefs = useRef({ baud: 0, timestamps: false, bauds: {} as Record<string, number>, stamp: {} as Record<string, StampState>, garbled: 0 });
  serialPrefs.current.baud = monitorBaud;
  serialPrefs.current.timestamps = timestamps;
  const [diagnostics, setDiagnostics] = useState<Diagnostic[]>([]);
  const [muted, setMuted] = useState(buzzerAudio.muted);
  const [panelHeight, setPanelHeight] = useState(() => Number(localStorage.getItem('sim.panelHeight')) || 240);
  useEffect(() => localStorage.setItem('sim.panelHeight', String(panelHeight)), [panelHeight]);
  useEffect(() => buzzerAudio.subscribe(() => setMuted(buzzerAudio.muted)), []);
  const [buildLog, setBuildLog] = useState('');
  const [tab, setTab] = useState<BottomTab>('serial');
  const [error, setError] = useState<string | null>(null);
  const bus = useMemo(() => new StateBus(), []);
  const probeStore = useMemo(() => new ProbeStore(bus), [bus]);
  const worker = useRef<Worker | null>(null);
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const canvasApi = useRef<CanvasApi | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [probes, setProbes] = useState<string[]>([]);
  const [fitKey, setFitKey] = useState(0);
  const undoStack = useRef<ProjectDef[]>([]);
  const redoStack = useRef<ProjectDef[]>([]);
  const dragBase = useRef<ProjectDef | null>(null);
  const projectRef = useRef<ProjectDef | null>(null);
  projectRef.current = project;

  const send = useCallback((msg: ToWorker) => worker.current?.postMessage(msg), []);
  const editable = status === 'idle';
  const [meterPin, setMeterPin] = useState<string | null>(null);

  /** Applies a circuit edit; `commit=false` is used for live drag updates (one undo step per drag). */
  const applyEdit = useCallback((next: ProjectDef, commit = true) => {
    const current = projectRef.current;
    if (!current || next === current) return;
    if (!commit) {
      dragBase.current ??= current;
    } else {
      undoStack.current.push(dragBase.current ?? current);
      if (undoStack.current.length > 200) undoStack.current.shift();
      redoStack.current = [];
      dragBase.current = null;
    }
    setProject(next);
  }, []);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev || !projectRef.current) return;
    redoStack.current.push(projectRef.current);
    setProject(prev);
    setSelection(null);
  }, []);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next || !projectRef.current) return;
    undoStack.current.push(projectRef.current);
    setProject(next);
    setSelection(null);
  }, []);

  useEffect(() => {
    const w = new SimWorker({ name: getLang() });
    worker.current = w;
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      const msg = e.data;
      if (msg.type === 'esp32') {
        window.api.esp32Command(msg.boardId, msg.command);
      } else if (msg.type === 'state') {
        bus.publish(msg);
        setSimTime(msg.time);
        setRatio(msg.ratio);
        const urls = Object.values(msg.parts).flatMap((st) => (Number(st.webPort) > 0 ? [`http://127.0.0.1:${st.webPort}/`] : []));
        setWebUrls((prev) => (prev.join() === urls.join() ? prev : urls));
        if (msg.serialBaud) {
          const prefs = serialPrefs.current;
          const changed = Object.keys({ ...prefs.bauds, ...msg.serialBaud }).some((id) => prefs.bauds[id] !== msg.serialBaud![id]);
          if (changed) {
            prefs.bauds = msg.serialBaud;
            setSketchBauds(msg.serialBaud);
          }
        }
        const prefs = serialPrefs.current;
        const incoming = Object.entries(msg.serial)
          .filter(([, text]) => text)
          .map(([id, raw]): [string, string] => {
            let text = raw;
            const sketchBaud = prefs.bauds[id] ?? 0;
            if (prefs.baud && sketchBaud && prefs.baud !== sketchBaud) {
              text = garbleText(text, (prefs.garbled += text.length));
            }
            if (prefs.timestamps) text = stampLines(text, msg.time, (prefs.stamp[id] ??= { atLineStart: true }));
            return [id, text];
          });
        if (incoming.length) {
          setSerial((prev) => {
            const next = { ...prev };
            for (const [id, text] of incoming) next[id] = ((next[id] ?? '') + text).slice(-MAX_SERIAL_CHARS);
            return next;
          });
        }
      } else if (msg.type === 'diagnostic') {
        setDiagnostics((prev) => [...prev.filter((d) => d.key !== msg.diagnostic.key), msg.diagnostic]);
        if (msg.diagnostic.level !== 'info') setTab('diagnostics');
      } else if (msg.type === 'diagnostics') {
        setDiagnostics((prev) => {
          if (msg.diagnostics.some((d) => d.level === 'error' && !prev.some((p) => p.key === d.key))) setTab('diagnostics');
          return msg.diagnostics;
        });
      } else if (msg.type === 'error') {
        setError(msg.message);
        setStatus('paused');
      }
    };
    const stopEsp32Events = window.api.onEsp32Event((event) => w.postMessage({ type: 'esp32-event', event } satisfies ToWorker));
    return () => {
      stopEsp32Events();
      w.terminate();
    };
  }, [bus]);

  const openProject = useCallback(
    (next: ProjectDef, path: string | null) => {
      setProject(next);
      setProjectPath(path);
      setActiveBoard(next.parts.find((p) => isBoardType(p.type))?.id ?? '');
      serialPrefs.current.stamp = {};
      setSerial({});
      setDiagnostics([]);
      setBuildLog('');
      setStatus('idle');
      setSimTime(0);
      setSelection(null);
      setFitKey((k) => k + 1);
      setProbes(wiredSignalPins(next).slice(0, 4));
      undoStack.current = [];
      redoStack.current = [];
      send({ type: 'load', project: next });
    },
    [send],
  );

  // While editing, keep the (stopped) simulation in sync so parts show their idle state.
  const circuitKey = project ? JSON.stringify([project.parts, project.wires]) : '';
  useEffect(() => {
    if (!project || status !== 'idle') return;
    const t = setTimeout(() => send({ type: 'load', project }), 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuitKey]);

  // Keep the code tab pointing at an existing board.
  useEffect(() => {
    if (!project) return;
    const boards = project.parts.filter((p) => isBoardType(p.type));
    if (!boards.some((b) => b.id === activeBoard)) setActiveBoard(boards[0]?.id ?? '');
  }, [project, activeBoard]);

  const deleteSelection = useCallback(() => {
    const p = projectRef.current;
    if (!p || !selection) return;
    applyEdit(selection.kind === 'part' ? removePart(p, selection.id) : removeWire(p, selection.index));
    setSelection(null);
  }, [selection, applyEdit]);

  /** After a part (or breadboard) settled: connect pins that sit on breadboard holes, drop stale connections. */
  const syncAutoWires = (id: string) => {
    setTimeout(() => {
      const pairs = canvasApi.current?.autoWires(id);
      const p = projectRef.current;
      if (pairs && p) applyEdit(setAutoWires(p, id, pairs));
    }, 60);
  };

  const addFromPalette = (type: string) => {
    if (!project) return;
    const c = canvasApi.current?.centerWorld() ?? { x: 0, y: 0 };
    const offset = (project.parts.length % 5) * 15;
    const next = addPart(project, { type, x: Math.round(c.x - 20 + offset), y: Math.round(c.y - 20 + offset) });
    applyEdit(next);
    const id = next.parts[next.parts.length - 1].id;
    setSelection({ kind: 'part', id });
    syncAutoWires(id);
  };

  useEffect(() => {
    window.api.listExamples().then((list) => {
      setExamples(list);
      const first = list.find((e) => e.id === 'button-led') ?? list[0];
      if (first) window.api.loadExample(first.id).then((o) => openProject(o.project, null));
    });
  }, [openProject]);

  const setMarkers = (diags: CompilerDiagnostic[]) => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    monaco.editor.setModelMarkers(
      model,
      'arduino-cli',
      diags
        .filter((d) => d.file.endsWith('.ino'))
        .map((d) => ({
          startLineNumber: d.line,
          startColumn: d.column,
          endLineNumber: d.line,
          endColumn: d.column + 1,
          message: d.message,
          severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
        })),
    );
  };

  const run = async () => {
    if (!project) return;
    setError(null);
    setStatus('compiling');
    setTab('build');
    setBuildLog(t('Derleniyor...\n', 'Compiling...\n'));
    setDiagnostics([]);
    serialPrefs.current.stamp = {};
    setSerial({});
    send({ type: 'load', project });
    const stopProgress = window.api.onCompileProgress((message) => setBuildLog((log) => log + message));
    try {
      for (const board of project.parts.filter((p) => isBoardType(p.type))) {
        const code = project.sketches[board.id];
        if (!code) continue;
        const result = await window.api.compile(code, boardFqbn(board.type)!);
        setBuildLog((log) => `${log}[${board.id}] ${result.success ? t('başarılı', 'succeeded') : t('HATA', 'ERROR')} (${result.cached ? t('önbellekten', 'cached') : `${(result.durationMs / 1000).toFixed(1)} s`})\n${result.sizeSummary ?? ''}\n${result.success ? '' : result.output}\n`);
        if (board.id === activeBoard) setMarkers(result.diagnostics);
        const firmware = result.hex ?? result.uf2 ?? result.bin;
        if (!result.success || !firmware) {
          setStatus('idle');
          return;
        }
        send({ type: 'firmware', boardId: board.id, firmware });
      }
      send({ type: 'speed', speed });
      send({ type: 'start' });
      setStatus('running');
      setTab('serial');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setStatus('idle');
    } finally {
      stopProgress();
    }
  };

  const stop = () => {
    if (project) send({ type: 'load', project });
    setStatus('idle');
  };

  const togglePause = () => {
    if (status === 'running') {
      send({ type: 'pause' });
      setStatus('paused');
    } else if (status === 'paused') {
      send({ type: 'start' });
      setStatus('running');
    }
  };

  const save = async () => {
    if (!project) return;
    const saved = await window.api.saveProject(project, projectPath);
    if (saved) setProjectPath(saved);
  };

  const open = async () => {
    try {
      const opened = await window.api.openProject();
      if (opened) openProject(opened.project, opened.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const onCodeChange = (code: string | undefined) => {
    if (!project || !activeBoard) return;
    setProject({ ...project, sketches: { ...project.sketches, [activeBoard]: code ?? '' } });
  };

  const onInput = useCallback(
    (partId: string, action: PartInputAction, value?: number, key?: string) => send({ type: 'input', partId, action, value, key }),
    [send],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
        return;
      }
      // Code editor and form fields keep their own shortcuts (Monaco has its own undo).
      if (target instanceof HTMLElement && (target.closest('.monaco-editor') || /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName))) return;
      if (!editable) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (e.ctrlKey && (key === 'y' || (key === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        e.preventDefault();
        deleteSelection();
      } else if (key === 'r' && !e.ctrlKey && selection?.kind === 'wire' && projectRef.current) {
        const p = projectRef.current;
        applyEdit({ ...p, wires: p.wires.map((w, i) => (i === selection.index ? { ...w, points: undefined } : w)) });
      } else if (key === 'r' && !e.ctrlKey && selection?.kind === 'part' && projectRef.current) {
        applyEdit(rotatePart(projectRef.current, selection.id));
        syncAutoWires(selection.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => send({ type: 'probe', pins: probes }), [probes, send]);
  useEffect(() => {
    if (editable) setMeterPin(null);
  }, [editable]);
  useEffect(() => send({ type: 'meter', pin: meterPin }), [meterPin, send]);
  useEffect(() => {
    if (!meterPin) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMeterPin(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [meterPin]);

  const probeOptions = useMemo(() => {
    if (!project) return [];
    const boardPins = project.parts.flatMap((p) => (BOARD_SIGNAL_PINS[p.type] ?? []).map((pin) => `${p.id}.${pin}`));
    const wired = project.wires.flatMap((w) => [w.from, w.to]).filter((r) => !POWER_PIN.test(r.slice(r.indexOf('.') + 1)));
    return [...new Set([...boardPins, ...wired])];
  }, [project]);

  const boards = project?.parts.filter((p) => isBoardType(p.type)) ?? [];
  const busy = status === 'compiling';

  return (
    <div className="app">
      <header className="toolbar">
        <span className="brand">{t('Geliştirici Kart Simülatörü', 'Dev Board Simulator')}</span>
        <select
          className="lang-select"
          value={getLang()}
          title={t('Arayüz dili (değişince uygulama yeniden yüklenir)', 'Interface language (the app reloads on change)')}
          onChange={(e) => {
            const lang = e.target.value === 'en' ? 'en' : 'tr';
            if (lang !== getLang() && window.confirm(t('Dil değişince uygulama yeniden yüklenir; kaydedilmemiş değişiklikler kaybolur. Devam edilsin mi?', 'Changing the language reloads the app; unsaved changes are lost. Continue?')))
              changeLanguage(lang);
          }}
        >
          <option value="tr">TR</option>
          <option value="en">EN</option>
        </select>
        <select
          className="examples"
          value=""
          title={t('Boş bir proje başlat', 'Start a blank project')}
          onChange={(e) => e.target.value && openProject(newProject(e.target.value), null)}
        >
          <option value="">{t('Yeni…', 'New…')}</option>
          <option value="arduino-uno">Arduino Uno</option>
          <option value="arduino-nano">Arduino Nano</option>
          <option value="arduino-mega">Arduino Mega 2560</option>
          <option value="pi-pico">Raspberry Pi Pico</option>
          <option value="esp32-devkit">ESP32 DevKit V1</option>
          <option value="esp32-c3-devkit">ESP32-C3 DevKitM-1</option>
        </select>
        <ExamplePicker
          examples={examples}
          onPick={(id) => window.api.loadExample(id).then((o) => openProject(o.project, null))}
        />
        <button onClick={open}>{t('Aç', 'Open')}</button>
        <button onClick={save} disabled={!project}>
          {t('Kaydet', 'Save')}
        </button>
        <span className="sep" />
        {status === 'running' || status === 'paused' ? (
          <button className="primary stop" onClick={stop} title={t('Simülasyonu durdur ve düzenleme moduna dön', 'Stop simulation and return to edit mode')}>
            {t('⏹ Durdur', '⏹ Stop')}
          </button>
        ) : (
          <button className="primary" onClick={run} disabled={!project || busy} title={t('Kodu derle ve simülasyonu başlat', 'Compile code and start simulation')}>
            {busy ? t('⏳ Derleniyor…', '⏳ Compiling…') : t('▶ Derle ve Çalıştır', '▶ Compile & Run')}
          </button>
        )}
        <button onClick={togglePause} disabled={status !== 'running' && status !== 'paused'}>
          {status === 'paused' ? t('⏵ Devam', '⏵ Resume') : t('⏸ Duraklat', '⏸ Pause')}
        </button>
        <button onClick={() => send({ type: 'reset' })} disabled={status === 'idle' || busy} title={t('Kartın RESET düğmesi: programı baştan başlatır', 'Board RESET button: restarts the program')}>
          ↻ Reset
        </button>
        <span className={`status-chip ${status}`}>
          {{ idle: t('✎ Düzenleme', '✎ Editing'), compiling: t('⏳ Derleniyor', '⏳ Compiling'), running: t('● Çalışıyor', '● Running'), paused: t('⏸ Duraklatıldı', '⏸ Paused') }[status]}
        </span>
        <select
          value={String(speed)}
          onChange={(e) => {
            const value: SpeedSetting = e.target.value === 'max' ? 'max' : Number(e.target.value);
            setSpeed(value);
            send({ type: 'speed', speed: value });
          }}
        >
          {SPEEDS.map((s) => (
            <option key={String(s.value)} value={String(s.value)}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          className={`sound-toggle ${muted ? 'muted' : ''}`}
          onClick={() => buzzerAudio.setMuted(!muted)}
          title={muted ? t('Ses kapalı (buzzer duyulmaz) — açmak için tıkla', 'Sound muted (buzzer silent) — click to unmute') : t('Ses açık — kapatmak için tıkla', 'Sound on — click to mute')}
        >
          {muted ? '🔇' : '🔊'}
        </button>
        {status !== 'idle' &&
          webUrls.map((url) => (
            <button
              key={url}
              className="web-open"
              onClick={() => window.open(url)}
              title={t(`Kartın web sunucusunu tarayıcıda aç (${url}). Seri monitördeki 192.168.1.x adresi yalnız sanal ağda geçerlidir.`, `Open the board's web server in the browser (${url}). The 192.168.1.x address in the serial monitor only exists on the virtual network.`)}
            >
              🌐 {t('Web sayfası', 'Web page')}
            </button>
          ))}
        <span className="sim-clock" title={t('Simülasyon zamanı / gerçek zamana oranı', 'Simulated time / real-time ratio')}>
          {(simTime / 1e9).toFixed(3)} s{status === 'running' ? t(` · %${Math.round(ratio * 100)}`, ` · ${Math.round(ratio * 100)}%`) : ''}
        </span>
        <span className="project-path">{projectPath ?? ''}</span>
      </header>

      {error && (
        <div className="error-bar" onClick={() => setError(null)}>
          {error} {t('(kapatmak için tıkla)', '(click to dismiss)')}
        </div>
      )}

      <main className="workspace">
        <section className="editor-pane">
          <div className="tabs">
            {boards.map((b) => (
              <button key={b.id} className={b.id === activeBoard ? 'active' : ''} onClick={() => setActiveBoard(b.id)}>
                {b.id}.ino
              </button>
            ))}
          </div>
          <Editor
            theme="vs-dark"
            language="cpp"
            path={`${activeBoard || 'sketch'}.ino`}
            value={project?.sketches[activeBoard] ?? ''}
            onChange={onCodeChange}
            onMount={(editor) => (editorRef.current = editor)}
            options={{ fontSize: 14, minimap: { enabled: false }, automaticLayout: true, scrollBeyondLastLine: false }}
          />
        </section>
        <section className="canvas-pane">
          <Palette disabled={!editable || !project} onAdd={addFromPalette} />
          <div className="canvas-area">
            {project && (
              <CircuitCanvas
                parts={project.parts}
                wires={project.wires}
                bus={bus}
                editable={editable}
                fitKey={fitKey}
                selection={selection}
                activeBoard={activeBoard}
                apiRef={canvasApi}
                onSelect={setSelection}
                onMoveWireEnd={(index, end, pin) => {
                  const p = projectRef.current!;
                  const wire = p.wires[index];
                  if (!wire || wire[end] === pin) return;
                  const other = wire[end === 'from' ? 'to' : 'from'];
                  const duplicate = p.wires.some((w, i) => i !== index && ((w.from === pin && w.to === other) || (w.from === other && w.to === pin)));
                  if (pin === other || duplicate) return;
                  applyEdit({ ...p, wires: p.wires.map((w, i) => (i === index ? { ...w, [end]: pin } : w)) });
                }}
                onMovePart={(id, x, y, commit) => {
                  applyEdit(updatePart(projectRef.current!, id, { x, y }), commit);
                  if (commit) syncAutoWires(id);
                }}
                onAddWire={(from, to, points) =>
                  applyEdit(addWire(projectRef.current!, { from, to, points: points.length ? points : undefined }))
                }
                onSetWirePoints={(index, points) => {
                  const p = projectRef.current!;
                  applyEdit({ ...p, wires: p.wires.map((w, i) => (i === index ? { ...w, points: points.length ? points : undefined } : w)) });
                }}
                onDeleteWire={(index) => {
                  applyEdit(removeWire(projectRef.current!, index));
                  setSelection(null);
                }}
                onInput={onInput}
                onMeterPin={setMeterPin}
              />
            )}
            <div className="canvas-tools">
              <button onClick={() => canvasApi.current?.fit()} title={t('Tüm devreyi ekrana sığdır', 'Fit entire circuit to screen')}>
                {t('⤢ Sığdır', '⤢ Fit')}
              </button>
              <button onClick={undo} disabled={!editable} title={t('Geri al (Ctrl+Z)', 'Undo (Ctrl+Z)')}>
                ↶
              </button>
              <button onClick={redo} disabled={!editable} title={t('Yinele (Ctrl+Y)', 'Redo (Ctrl+Y)')}>
                ↷
              </button>
            </div>
            {project && meterPin && (
              <PinMeter
                pin={meterPin}
                partType={project.parts.find((p) => p.id === meterPin.slice(0, meterPin.indexOf('.')))?.type ?? ''}
                bus={bus}
                store={probeStore}
                onClose={() => setMeterPin(null)}
              />
            )}
            {project && selection && (
              <PropertyPanel
                bus={bus}
                selection={selection}
                parts={project.parts}
                wires={project.wires}
                editable={editable}
                onPropChange={(id, key, value, commit) => {
                  const part = projectRef.current!.parts.find((p) => p.id === id);
                  applyEdit(updatePart(projectRef.current!, id, { props: { ...(part?.props ?? {}), [key]: value } }), commit);
                }}
                onLiveChange={(partId, key, value) => send({ type: 'input', partId, action: 'set', key, value })}
                onTextSend={(partId, key, text) => send({ type: 'input', partId, action: 'text', key, text })}
                onWireColor={(index, color) =>
                  applyEdit({
                    ...projectRef.current!,
                    wires: projectRef.current!.wires.map((w, i) => (i === index ? { ...w, color } : w)),
                  })
                }
                onRename={(id, newId) => {
                  const next = renamePart(projectRef.current!, id, newId);
                  if (next === projectRef.current) return false;
                  applyEdit(next);
                  setSelection({ kind: 'part', id: newId });
                  if (activeBoard === id) setActiveBoard(newId);
                  if (meterPin?.startsWith(id + '.')) setMeterPin(null);
                  return true;
                }}
                onRotate={(id) => {
                  applyEdit(rotatePart(projectRef.current!, id));
                  syncAutoWires(id);
                }}
                onDelete={deleteSelection}
                onClose={() => setSelection(null)}
              />
            )}
          </div>
        </section>
      </main>

      <footer className="bottom-panel" style={{ flexBasis: panelHeight }}>
        <div
          className="panel-resizer"
          title={t('Sürükle: paneli büyüt/küçült', 'Drag to resize panel')}
          onPointerDown={(e) => {
            const startY = e.clientY;
            const startH = panelHeight;
            const onMove = (ev: PointerEvent) =>
              setPanelHeight(Math.round(Math.min(window.innerHeight * 0.75, Math.max(140, startH + startY - ev.clientY))));
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
        />
        <div className="tabs">
          <button className={tab === 'serial' ? 'active' : ''} onClick={() => setTab('serial')}>
            {t('Seri Monitör', 'Serial Monitor')}
          </button>
          <button className={tab === 'analyzer' ? 'active' : ''} onClick={() => setTab('analyzer')}>
            {t('Lojik Analizör', 'Logic Analyzer')}
          </button>
          <button className={tab === 'diagnostics' ? 'active' : ''} onClick={() => setTab('diagnostics')}>
            {t('Uyarılar', 'Warnings')}{' '}
            {diagnostics.length > 0 && (
              <span className={`badge ${diagnostics.some((d) => d.level === 'error') ? 'badge-error' : ''}`}>{diagnostics.length}</span>
            )}
          </button>
          <button className={tab === 'build' ? 'active' : ''} onClick={() => setTab('build')}>
            {t('Derleme Çıktısı', 'Build Output')}
          </button>
        </div>
        <div className="panel-body">
          {tab === 'serial' && (
            <SerialMonitor
              boards={boards.map((b) => b.id)}
              output={serial}
              onSend={(boardId, text) => send({ type: 'serial-in', boardId, text })}
              onClear={() => {
                serialPrefs.current.stamp = {};
                setSerial({});
              }}
              baud={monitorBaud}
              onBaudChange={setMonitorBaud}
              sketchBaud={sketchBauds[activeBoard] ?? Object.values(sketchBauds)[0] ?? 0}
              timestamps={timestamps}
              onTimestampsChange={setTimestamps}
            />
          )}
          {tab === 'analyzer' && (
            <LogicAnalyzer bus={bus} store={probeStore} options={probeOptions} channels={probes} onChannelsChange={setProbes} />
          )}
          {tab === 'diagnostics' && (
            <ul className="diagnostics">
              {diagnostics.length === 0 && <li className="muted">{t('Uyarı yok.', 'No warnings.')}</li>}
              {[...diagnostics]
                .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
                .map((d) => (
                  <li
                    key={d.key}
                    className={`${d.level} ${d.partId ? 'clickable' : ''}`}
                    title={d.partId ? t('Tıkla: ilgili parçayı seç', 'Click to select part') : undefined}
                    onClick={() => d.partId && project?.parts.some((p) => p.id === d.partId) && setSelection({ kind: 'part', id: d.partId })}
                  >
                    <div>
                      <span className="level-icon">{LEVEL_ICON[d.level]}</span>
                      <span className="time">{(d.time / 1e9).toFixed(3)} s</span> {withLocalLinks(d.message)}
                    </div>
                    {d.hint && <div className="hint">💡 {d.hint}</div>}
                  </li>
                ))}
            </ul>
          )}
          {tab === 'build' && <pre className="build-log">{buildLog || t('Henüz derleme yapılmadı.', 'Not compiled yet.')}</pre>}
        </div>
      </footer>
    </div>
  );
}
