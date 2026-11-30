import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NS_PER_MS, Simulation, parseDuration } from '@sim/core';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host } from '@sim/mcu-esp32/node';
import { AvrBoard } from '@sim/mcu-avr';
import { McuBoard, ProjectDef, boardFqbn, buildSimulation, disposeSimulation, isBoardType, loadFirmware, PartDef } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

setEsp32HostFactory(() => new NodeEsp32Host());

export const VALIDATION_DIR = path.dirname(fileURLToPath(import.meta.url));
/** Folder holding the scenario folders; `VALIDATION_ROOT` points it elsewhere (e.g. the training-curriculum solutions). */
export const SCENARIO_ROOT = process.env.VALIDATION_ROOT ? path.resolve(process.env.VALIDATION_ROOT) : VALIDATION_DIR;

export type PinCheckKind = 'period' | 'high-time' | 'low-time' | 'edges' | 'byte-time';

export interface PinCheck {
  part: string;
  pin: string;
  check: PinCheckKind;
  /** Bounds in ms (`edges`: rising-edge count). */
  min?: number;
  max?: number;
  /** Minimum number of measurements that must exist (default 2). */
  count?: number;
  /** Ignore edges before this time (duration string, e.g. "100ms"). */
  after?: string;
  /** Ignore edges after this time. */
  before?: string;
  /** Logic threshold in volts (default 1.65). */
  threshold?: number;
  /** `byte-time` only: UART baud rate (default 9600). */
  baud?: number;
}

export interface EepromCheck {
  part: string;
  address: number;
  min: number;
  max: number;
}

/** Looks at a part's `getState()` value at the end of the run: a number, an array/string as text, or the count of non-zero entries. */
export interface StateCheck {
  part: string;
  key: string;
  kind: 'number' | 'text' | 'nonzero';
  min?: number;
  max?: number;
  matches?: string;
}

export interface ScheduledInput {
  at: string;
  part: string;
  /** Part input action, or `serial` to write `text` to a board's UART. */
  action: 'press' | 'release' | 'value' | 'set' | 'text' | 'serial';
  key?: string;
  value?: number;
  text?: string;
}

export interface Scenario {
  title: string;
  /** Example path (`Library/examples/x/x.ino`, `core:avr|esp32|rp2040/...`, `builtin:Name`, `sketch:Folder` from the user's sketchbook), or one per board id. */
  source: string | Record<string, string>;
  until: string;
  expect: string[];
  notExpect?: string[];
  pins?: PinCheck[];
  eeprom?: EepromCheck[];
  state?: StateCheck[];
  inputs?: ScheduledInput[];
  /** Folders under `<sketchbook>/libraries` that the sketch needs; copied into the simulator's library folder when missing. */
  libraries?: string[];
  /** Minimal edits to the example, only when it cannot run unchanged; `note` must explain why. */
  patches?: { find: string; replace: string }[];
  note?: string;
  knownFailure?: string;
  /** Regexes that must each match some circuit diagnostic (warning/error) raised during the run. */
  warnings?: string[];
  /** Fail on any diagnostic not matched by `warnings` (a correct circuit should stay silent). */
  strictWarnings?: boolean;
}

export type ScenarioStatus = 'pass' | 'fail' | 'known' | 'xpass';

export interface ScenarioResult {
  name: string;
  status: ScenarioStatus;
  problems: string[];
  serialTail: string[];
  diagnostics?: string[];
  realtimePct: number;
  wallMs: number;
}

export function listScenarios(filter?: string): string[] {
  return readdirSync(SCENARIO_ROOT, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(path.join(SCENARIO_ROOT, d.name, 'scenario.json')))
    .map((d) => d.name)
    .filter((name) => !filter || name.includes(filter))
    .sort();
}

export function loadScenario(name: string): Scenario {
  return JSON.parse(readFileSync(path.join(SCENARIO_ROOT, name, 'scenario.json'), 'utf8').replace(/^﻿/, '')) as Scenario;
}

export function scenarioUsesEsp32(name: string): boolean {
  const project = loadProjectDir(path.join(SCENARIO_ROOT, name));
  return project.parts.some((p) => p.type.startsWith('esp32'));
}

const dataDir = (): string => defaultCliOptions().dataDir;

const CORE_PACKAGES: Record<string, string> = { avr: 'arduino', esp32: 'esp32', rp2040: 'rp2040' };

/** The user's Arduino sketchbook (sketches in `<name>/<name>.ino` + tabs, libraries in `libraries/`). */
export const SKETCHBOOK_DIR = process.env.ARDUINO_SKETCHBOOK ?? 'C:/Users/ahmet/OneDrive/Belgeler/Arduino';

export function sketchbookAvailable(scenario: Scenario): boolean {
  const sources = typeof scenario.source === 'string' ? [scenario.source] : Object.values(scenario.source);
  return !sources.some((s) => s.startsWith('sketch:')) || existsSync(SKETCHBOOK_DIR);
}

/** Copies sketchbook libraries the sketch needs into the compiler's user library folder (arduino-cli finds them there). */
function provideLibraries(names: string[] = []): void {
  for (const name of names) {
    const target = path.join(dataDir(), 'user', 'libraries', name);
    if (!existsSync(target)) cpSync(path.join(SKETCHBOOK_DIR, 'libraries', name), target, { recursive: true });
  }
}

/** A sketch folder is the main `<folder>.ino` followed by the other tabs in alphabetical order, like the Arduino IDE builds it. */
function readSketchFolder(name: string): string {
  const dir = path.join(SKETCHBOOK_DIR, name);
  const base = path.basename(name);
  const tabs = readdirSync(dir).filter((f) => f.endsWith('.ino') && f !== `${base}.ino`).sort();
  return [`${base}.ino`, ...tabs].map((f) => readFileSync(path.join(dir, f), 'utf8').replace(/^﻿/, '')).join('\n');
}

export function resolveSource(source: string): string {
  if (source.startsWith('builtin:')) return path.join(VALIDATION_DIR, 'builtin', `${source.slice(8)}.ino`);
  if (source.startsWith('core:')) {
    const [arch, ...rest] = source.slice(5).split('/');
    const archDir = path.join(dataDir(), 'data', 'packages', CORE_PACKAGES[arch], 'hardware', arch);
    const version = readdirSync(archDir).sort().at(-1)!;
    return path.join(archDir, version, 'libraries', ...rest);
  }
  return path.join(dataDir(), 'user', 'libraries', ...source.split('/'));
}

function readSketch(source: string, scenario: Scenario, dir: string): string {
  const file = source.startsWith('local:') ? path.join(dir, source.slice(6)) : source.startsWith('sketch:') ? null : resolveSource(source);
  let code = file ? readFileSync(file, 'utf8').replace(/^﻿/, '') : readSketchFolder(source.slice(7));
  for (const { find, replace } of scenario.patches ?? []) {
    if (!code.includes(find)) throw new Error(`patch hedefi sketch'te yok: ${find}`);
    code = code.split(find).join(replace);
  }
  return code;
}

const diagnosticsOf = new Map<string, string[]>();

interface Edge {
  t: number;
  high: boolean;
}

const cli = new ArduinoCli(defaultCliOptions());
const PACE_SLICE_NS = 10 * NS_PER_MS;

/** QEMU only runs in real time, so a simulation with an ESP32 is advanced in slices no faster than the wall clock. */
async function runPaced(sim: Simulation, durationNs: number): Promise<void> {
  const started = performance.now();
  const end = sim.now + durationNs;
  while (sim.now < end) {
    const before = sim.now;
    const wallNs = (performance.now() - started) * NS_PER_MS;
    sim.runFor(Math.min(end - sim.now, Math.max(PACE_SLICE_NS, wallNs - sim.now)));
    const ahead = sim.now / NS_PER_MS - (performance.now() - started);
    const stalled = sim.now === before;
    await new Promise((resolve) => (ahead > 1 || stalled ? setTimeout(resolve, stalled ? 1 : ahead) : setImmediate(resolve)));
  }
}

const fmt = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(3));

function inRange(values: number[], check: PinCheck, label: string): string[] {
  const needed = check.count ?? 2;
  const where = `${check.part}.${check.pin} ${check.check}`;
  if (values.length < needed) return [`${where}: ${label} sayısı ${values.length} (en az ${needed} bekleniyordu)`];
  const outside = values.filter((v) => (check.min !== undefined && v < check.min) || (check.max !== undefined && v > check.max));
  if (!outside.length) return [];
  const samples = outside.slice(0, 4).map(fmt).join(', ');
  return [`${where}: ${values.length} ${label} içinde ${outside.length} tanesi [${check.min ?? '-'}, ${check.max ?? '-'}] dışında (örnek: ${samples})`];
}

/** Start-bit times (ms) of 8N1 frames on a UART line. */
function frameStarts(edges: Edge[], baud: number): number[] {
  const bit = 1000 / baud;
  const starts: number[] = [];
  let nextAllowed = -Infinity;
  for (const e of edges) {
    if (e.high || e.t < nextAllowed) continue;
    starts.push(e.t);
    nextAllowed = e.t + 9.5 * bit;
  }
  return starts;
}

function evaluatePin(check: PinCheck, allEdges: Edge[]): string[] {
  const after = check.after ? parseDuration(check.after) / NS_PER_MS : 0;
  const before = check.before ? parseDuration(check.before) / NS_PER_MS : Infinity;
  const edges = allEdges.filter((e) => e.t >= after && e.t <= before);
  const rising = edges.filter((e) => e.high).map((e) => e.t);
  switch (check.check) {
    case 'period':
      return inRange(rising.slice(1).map((t, i) => t - rising[i]), check, 'periyot');
    case 'edges':
      return inRange([rising.length], { ...check, count: 1 }, 'kenar');
    case 'high-time':
    case 'low-time': {
      const wantHigh = check.check === 'high-time';
      const widths: number[] = [];
      edges.forEach((e, i) => {
        if (e.high === wantHigh && edges[i + 1]) widths.push(edges[i + 1].t - e.t);
      });
      return inRange(widths, check, 'darbe');
    }
    case 'byte-time': {
      const frame = (10 * 1000) / (check.baud ?? 9600);
      const starts = frameStarts(edges, check.baud ?? 9600);
      const gaps = starts.slice(1).map((t, i) => t - starts[i]).filter((g) => g < 2.5 * frame);
      return inRange(gaps, check, 'ardışık bayt');
    }
  }
}

function evaluateState(sim: Simulation, check: StateCheck): string[] {
  const value = sim.getPart(check.part).getState()[check.key];
  const where = `${check.part}.${check.key}`;
  if (check.kind === 'text') {
    const text = Array.isArray(value) ? value.map((v) => (typeof v === 'number' ? String.fromCharCode(v) : String(v))).join('') : String(value);
    return new RegExp(check.matches ?? '', 'm').test(text) ? [] : [`${where}: /${check.matches}/ eşleşmedi, değer: ${JSON.stringify(text).slice(0, 200)}`];
  }
  const n = check.kind === 'nonzero' ? Array.from(value as ArrayLike<number>).filter((v) => v !== 0).length : Number(value);
  const problems: string[] = [];
  if (check.min !== undefined && !(n >= check.min)) problems.push(`${where} = ${fmt(n)} < ${check.min}`);
  if (check.max !== undefined && !(n <= check.max)) problems.push(`${where} = ${fmt(n)} > ${check.max}`);
  return problems;
}

function scheduleInputs(sim: Simulation, inputs: ScheduledInput[]): void {
  for (const input of inputs) {
    sim.scheduleAt(parseDuration(input.at), () => {
      const part = sim.getPart(input.part);
      if (input.action === 'serial') (part as McuBoard).serialWrite(input.text ?? '');
      else part.handleInput(input.action, input.value, input.key, input.text);
    });
  }
}

function boardParts(project: ProjectDef): PartDef[] {
  return project.parts.filter((p) => isBoardType(p.type));
}

export async function runScenario(name: string): Promise<ScenarioResult> {
  const scenario = loadScenario(name);
  const dir = path.join(SCENARIO_ROOT, name);
  const project = loadProjectDir(dir);
  const boards = boardParts(project);
  const sources = typeof scenario.source === 'string' ? { [boards[0].id]: scenario.source } : scenario.source;
  if (typeof scenario.source === 'string' && boards.length !== 1) throw new Error('birden fazla kart için source nesne olmalı');

  const problems: string[] = [];
  const serial = new Map<string, string>();
  provideLibraries(scenario.libraries);
  const sim = buildSimulation(project);
  const started = performance.now();
  const until = parseDuration(scenario.until);
  try {
    for (const board of boards) {
      const source = sources[board.id];
      if (!source) throw new Error(`${board.id} için kaynak yok`);
      const result = await compileWithLibraries(cli, { code: readSketch(source, scenario, dir), fqbn: boardFqbn(board.type)! });
      const firmware = result.hex ?? result.uf2 ?? result.bin;
      if (!result.success || !firmware) {
        problems.push(`${board.id} derleme hatası:\n${result.output.split('\n').slice(-12).join('\n')}`);
        return finish(name, scenario, problems, serial, 0, performance.now() - started);
      }
      loadFirmware(sim, board.id, firmware);
      serial.set(board.id, '');
      sim.getPart<McuBoard>(board.id).onSerial((byte) => serial.set(board.id, serial.get(board.id)! + String.fromCharCode(byte)));
    }

    const threshold = (c: PinCheck): number => c.threshold ?? 1.65;
    const recorded = new Map<string, Edge[]>();
    for (const check of scenario.pins ?? []) {
      const key = `${check.part}.${check.pin}@${threshold(check)}`;
      if (recorded.has(key)) continue;
      const edges: Edge[] = [];
      recorded.set(key, edges);
      sim.getPart(check.part).pin(check.pin).onChange((p) => {
        const high = p.voltage > threshold(check);
        if (!edges.length || edges.at(-1)!.high !== high) edges.push({ t: sim.now / NS_PER_MS, high });
      });
    }
    scheduleInputs(sim, scenario.inputs ?? []);

    const wallStart = performance.now();
    if ([...sim.parts.values()].some((part) => part instanceof Esp32Board)) await runPaced(sim, until);
    else sim.runFor(until);
    const wall = performance.now() - wallStart;

    const text = [...serial.values()].join('\n').replace(/\r/g, '');
    for (const re of scenario.expect) if (!new RegExp(re, 'm').test(text)) problems.push(`beklenen çıktı yok: /${re}/`);
    for (const re of scenario.notExpect ?? []) if (new RegExp(re, 'm').test(text)) problems.push(`istenmeyen çıktı var: /${re}/`);
    for (const check of scenario.pins ?? []) problems.push(...evaluatePin(check, recorded.get(`${check.part}.${check.pin}@${threshold(check)}`)!));
    for (const check of scenario.state ?? []) problems.push(...evaluateState(sim, check));
    const diagnostics = sim.circuit.getDiagnostics().map((d) => `[${d.level}] ${d.message}${d.hint ? ` — ${d.hint}` : ''}`);
    diagnosticsOf.set(name, diagnostics);
    for (const re of scenario.warnings ?? []) if (!diagnostics.some((d) => new RegExp(re).test(d))) problems.push(`beklenen uyarı yok: /${re}/`);
    if (scenario.strictWarnings) {
      for (const d of diagnostics) if (!(scenario.warnings ?? []).some((re) => new RegExp(re).test(d))) problems.push(`beklenmeyen uyarı: ${d}`);
    }
    for (const check of scenario.eeprom ?? []) {
      const value = sim.getPart<AvrBoard>(check.part).readEeprom(check.address);
      if (value < check.min || value > check.max) problems.push(`${check.part} EEPROM[${check.address}] = ${value} (beklenen ${check.min}..${check.max})`);
    }
    return finish(name, scenario, problems, serial, (until / 1e6 / wall) * 100, wall);
  } finally {
    disposeSimulation(sim);
  }
}

function finish(name: string, scenario: Scenario, problems: string[], serial: Map<string, string>, realtimePct: number, wallMs: number): ScenarioResult {
  const failed = problems.length > 0;
  const status: ScenarioStatus = scenario.knownFailure ? (failed ? 'known' : 'xpass') : failed ? 'fail' : 'pass';
  const lines = [...serial.values()].join('\n').replace(/\r/g, '').split('\n').filter(Boolean);
  return { name, status, problems, serialTail: lines.slice(-Number(process.env.VALIDATION_TAIL ?? 10)), realtimePct, wallMs, diagnostics: diagnosticsOf.get(name) };
}
