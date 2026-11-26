/// <reference lib="webworker" />
import './worker-lang';
import { NS_PER_MS, Simulation, type Pin } from '@sim/core';
import { AvrBoard } from '@sim/mcu-avr';
import { setEsp32HostFactory } from '@sim/mcu-esp32';
import { Firmware, ProjectDef, buildSimulation, disposeSimulation, isMcuBoard, loadFirmware, setSimulationPaused } from '@sim/project';
import { createWorkerEsp32Host, deliverEsp32Event } from './esp32-worker-host';
import type { FromWorker, ProbeSamples, SpeedSetting, StateFrame, ToWorker } from './protocol';

const TICK_MS = 8;
const FRAME_MS = 33;
const MAX_STEP_MS = 50; // never try to catch up more than this per tick (avoids a death spiral)

let project: ProjectDef | null = null;
let sim: Simulation | null = null;
const firmware = new Map<string, Firmware>();
let serialBuffers: Record<string, string> = {};
let probeRefs: string[] = [];
let meterRef: string | null = null;
let probeBuffers: Record<string, ProbeSamples> = {};
let probeCleanup: (() => void)[] = [];
let running = false;
let speed: SpeedSetting = 1;
let timer: ReturnType<typeof setTimeout> | null = null;
let lastTick = 0;
let lastFrame = 0;
let frameSimStart = 0;
let frameWallStart = 0;

const post = (msg: FromWorker) => (self as unknown as Worker).postMessage(msg);
setEsp32HostFactory((boardId) => createWorkerEsp32Host(boardId, post));

function build(): void {
  if (!project) return;
  if (sim) disposeSimulation(sim);
  sim = buildSimulation(project);
  serialBuffers = {};
  sim.circuit.diagnosticListener = (diagnostic) => post({ type: 'diagnostic', diagnostic });
  // Problems found while building (e.g. 5V wired to GND) were raised before the listener existed.
  post({ type: 'diagnostics', diagnostics: sim.circuit.getDiagnostics() });
  for (const part of sim.parts.values()) {
    if (!isMcuBoard(part)) continue;
    serialBuffers[part.id] = '';
    part.onSerial((byte) => (serialBuffers[part.id] += String.fromCharCode(byte)));
    const image = firmware.get(part.id);
    if (image) loadFirmware(sim, part.id, image);
  }
  attachProbes();
  attachWires();
  postFrame(1);
}

/** Records every voltage change (>= 10 mV, or to/from floating) of the probed pins with its simulated timestamp. */
function attachProbes(): void {
  probeCleanup.forEach((off) => off());
  probeCleanup = [];
  probeBuffers = {};
  if (!sim) return;
  for (const ref of new Set(meterRef ? [...probeRefs, meterRef] : probeRefs)) {
    let pin;
    try {
      pin = sim.resolvePin(ref);
    } catch {
      continue;
    }
    const s = sim;
    let last = pin.traceVoltage;
    probeBuffers[ref] = [[s.now, last]];
    probeCleanup.push(
      pin.onTrace((p) => {
        const v = p.traceVoltage;
        if (Number.isNaN(v) ? Number.isNaN(last) : Math.abs(v - last) < 0.01) return;
        last = v;
        probeBuffers[ref].push([s.now, v]);
      }),
    );
  }
}

function readMeter(): StateFrame['meter'] {
  if (!sim || !meterRef) return null;
  try {
    const pin = sim.resolvePin(meterRef);
    // A breadboard hole only joins wires: show what the sources feed into that strip/rail instead of 0 A.
    const strip = (pin.owner as { type?: string }).type === 'breadboard' && pin.net;
    const line = strip ? sim.circuit.netSupplyCurrent(strip) : undefined;
    return { ref: meterRef, volts: pin.voltage, amps: sim.circuit.pinCurrent(pin), line, driven: !!pin.thevenin };
  } catch {
    return null;
  }
}

const DATA_PIN = /^(SDA|SCL|TX|RX|TXD|RXD|MOSI|MISO|SCK)$/i;
type WireProbe = { pin: Pin | null; lastActivity: number };
let wireProbes: WireProbe[] = [];
let wireCleanup: (() => void)[] = [];

/** Resolves one pin per project wire; data lines (UART/I2C/SPI) get an activity counter on their net. */
function attachWires(): void {
  wireCleanup.forEach((off) => off());
  wireCleanup = [];
  wireProbes = [];
  if (!sim || !project) return;
  for (const wire of project.wires) {
    let pin: Pin | null = null;
    try {
      pin = sim.resolvePin(wire.from);
    } catch {
      pin = null;
    }
    const isData = [wire.from, wire.to].some((ref) => DATA_PIN.test(ref.slice(ref.indexOf('.') + 1)));
    if (pin && isData) wireCleanup.push(pin.onChange((p) => p.net && p.net.activity++));
    wireProbes.push({ pin, lastActivity: pin?.net?.activity ?? 0 });
  }
}

function readWires(): StateFrame['wires'] {
  const volts: number[] = [];
  const active: number[] = [];
  for (const probe of wireProbes) {
    const activity = probe.pin?.net?.activity ?? 0;
    volts.push(probe.pin ? probe.pin.voltage : Number.NaN);
    active.push(activity !== probe.lastActivity ? 1 : 0);
    probe.lastActivity = activity;
  }
  return { volts, active };
}

function readSerialBauds(): Record<string, number> {
  const bauds: Record<string, number> = {};
  if (!sim) return bauds;
  for (const part of sim.parts.values()) if (part instanceof AvrBoard) bauds[part.id] = part.serialBaud;
  return bauds;
}

function postFrame(ratio: number): void {
  if (!sim) return;
  const parts: StateFrame['parts'] = {};
  for (const part of sim.parts.values()) parts[part.id] = part.getState();
  post({ type: 'state', time: sim.now, ratio, parts, serial: serialBuffers, serialBaud: readSerialBauds(), probes: probeBuffers, meter: readMeter(), wires: readWires() });
  for (const id of Object.keys(serialBuffers)) serialBuffers[id] = '';
  for (const ref of Object.keys(probeBuffers)) probeBuffers[ref] = [];
}

function tick(): void {
  timer = null;
  if (!running || !sim) return;
  const now = performance.now();
  const wallDelta = now - lastTick;
  lastTick = now;
  try {
    if (speed === 'max') {
      const until = performance.now() + TICK_MS;
      while (performance.now() < until) sim.runFor(NS_PER_MS);
    } else {
      sim.runFor(Math.min(wallDelta, MAX_STEP_MS) * speed * NS_PER_MS);
    }
  } catch (err) {
    running = false;
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
    return;
  }
  if (now - lastFrame >= FRAME_MS) {
    const wall = now - frameWallStart;
    const simulated = (sim.now - frameSimStart) / NS_PER_MS;
    postFrame(wall > 0 ? simulated / wall : 0);
    lastFrame = now;
    frameWallStart = now;
    frameSimStart = sim.now;
  }
  timer = setTimeout(tick, Math.max(0, TICK_MS - (performance.now() - now)));
}

function start(): void {
  if (running || !sim) return;
  running = true;
  setSimulationPaused(sim, false);
  lastTick = lastFrame = frameWallStart = performance.now();
  frameSimStart = sim.now;
  tick();
}

function pause(): void {
  running = false;
  if (sim) setSimulationPaused(sim, true);
  if (timer) clearTimeout(timer);
  timer = null;
  postFrame(0);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const msg = event.data;
  try {
    switch (msg.type) {
      case 'load':
        pause();
        project = msg.project;
        firmware.clear();
        build();
        break;
      case 'firmware':
        firmware.set(msg.boardId, msg.firmware);
        if (sim) loadFirmware(sim, msg.boardId, msg.firmware);
        break;
      case 'start':
        start();
        break;
      case 'pause':
        pause();
        break;
      case 'reset': {
        const wasRunning = running;
        pause();
        build();
        if (wasRunning) start();
        break;
      }
      case 'speed':
        speed = msg.speed;
        break;
      case 'input': {
        sim?.parts.get(msg.partId)?.handleInput(msg.action, msg.value, msg.key, msg.text);
        break;
      }
      case 'probe':
        probeRefs = msg.pins;
        attachProbes();
        break;
      case 'meter':
        meterRef = msg.pin;
        attachProbes();
        postFrame(1);
        break;
      case 'esp32-event':
        deliverEsp32Event(msg.event);
        break;
      case 'serial-in': {
        const board = sim?.parts.get(msg.boardId);
        if (board && isMcuBoard(board)) board.serialWrite(msg.text);
        break;
      }
    }
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
