import path from 'node:path';
import { NS_PER_MS, Simulation, formatTime, parseDuration, t } from '@sim/core';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import { Esp32Board, setEsp32HostFactory } from '@sim/mcu-esp32';
import { NodeEsp32Host } from '@sim/mcu-esp32/node';
import { McuBoard, boardFqbn, buildSimulation, disposeSimulation, isBoardType, loadFirmware } from '@sim/project';
import { loadProjectDir } from '@sim/project/node';

interface RunArgs {
  dir: string;
  until: number;
  expect: RegExp[];
  sliceNs?: number;
}

function parseArgs(argv: string[]): RunArgs {
  const [command, dir, ...rest] = argv;
  if (command !== 'run' || !dir) {
    console.error(
      t(
        'Kullanım: sim run <proje-klasörü> [--until 2s] [--expect <regex>]... [--slice 50us]',
        'Usage: sim run <project-dir> [--until 2s] [--expect <regex>]... [--slice 50us]',
      ),
    );
    process.exit(2);
  }
  const args: RunArgs = { dir: path.resolve(dir), until: parseDuration('2s'), expect: [] };
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i];
    const value = rest[++i];
    if (value === undefined) throw new Error(t(`${flag} için değer eksik`, `Missing value for ${flag}`));
    if (flag === '--until') args.until = parseDuration(value);
    else if (flag === '--expect') args.expect.push(new RegExp(value));
    else if (flag === '--slice') args.sliceNs = parseDuration(value);
    else throw new Error(t(`Bilinmeyen seçenek: ${flag}`, `Unknown option: ${flag}`));
  }
  return args;
}

setEsp32HostFactory(() => new NodeEsp32Host());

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
    // Timers are coarse on Windows: only sleep when ahead (or held back by QEMU's horizon), otherwise just
    // yield so socket events get processed.
    const stalled = sim.now === before;
    await new Promise((resolve) => (ahead > 1 || stalled ? setTimeout(resolve, stalled ? 1 : ahead) : setImmediate(resolve)));
  }
}

async function run(args: RunArgs): Promise<number> {
  const project = loadProjectDir(args.dir);
  const cli = new ArduinoCli(defaultCliOptions());
  const sim = buildSimulation(project, { sliceNs: args.sliceNs });
  const serialText = new Map<string, string>();

  for (const part of project.parts.filter((p) => isBoardType(p.type))) {
    const code = project.sketches[part.id];
    if (!code) continue;
    const result = await compileWithLibraries(cli, { code, fqbn: boardFqbn(part.type)! }, (lib) =>
      console.log(t(`[${part.id}] kütüphane kuruluyor: ${lib}`, `[${part.id}] installing library: ${lib}`)),
    );
    const firmware = result.hex ?? result.uf2 ?? result.bin;
    if (!result.success || !firmware) {
      console.error(t(`[${part.id}] derleme hatası:\n${result.output}`, `[${part.id}] compile error:\n${result.output}`));
      return 1;
    }
    console.log(
      t(
        `[${part.id}] derlendi (${result.cached ? 'önbellek' : `${result.durationMs} ms`})`,
        `[${part.id}] compiled (${result.cached ? 'cached' : `${result.durationMs} ms`})`,
      ),
    );
    loadFirmware(sim, part.id, firmware);
    const board = sim.getPart<McuBoard>(part.id);
    let line = '';
    serialText.set(part.id, '');
    board.onSerial((byte) => {
      const ch = String.fromCharCode(byte);
      serialText.set(part.id, serialText.get(part.id)! + ch);
      if (ch === '\n') {
        console.log(`${formatTime(sim.now).padStart(11)} [${part.id}] ${line.replace(/\r$/, '')}`);
        line = '';
      } else line += ch;
    });
  }

  sim.circuit.diagnosticListener = (d) => console.log(`${formatTime(d.time).padStart(11)} [${d.level}] ${d.message}`);
  const started = performance.now();
  try {
    if ([...sim.parts.values()].some((part) => part instanceof Esp32Board)) await runPaced(sim, args.until);
    else sim.runFor(args.until);
  } finally {
    disposeSimulation(sim);
  }
  const wall = performance.now() - started;
  console.log(
    t(
      `--- ${formatTime(args.until)} simüle edildi, ${wall.toFixed(0)} ms sürdü (gerçek zamanın %${((args.until / 1e6 / wall) * 100).toFixed(0)}'i)`,
      `--- simulated ${formatTime(args.until)} in ${wall.toFixed(0)} ms (${((args.until / 1e6 / wall) * 100).toFixed(0)}% of real time)`,
    ),
  );

  const allSerial = [...serialText.values()].join('\n');
  let failed = 0;
  for (const re of args.expect) {
    const ok = re.test(allSerial);
    if (!ok) failed++;
    console.log(t(`${ok ? 'GEÇTİ' : 'KALDI'}: /${re.source}/`, `${ok ? 'PASS' : 'FAIL'}: /${re.source}/`));
  }
  return failed ? 1 : 0;
}

run(parseArgs(process.argv.slice(2)))
  .then((code) => process.exit(code))
  .catch((err) => {
    console.error(err instanceof Error ? (process.env.SIM_DEBUG ? err.stack : err.message) : err);
    process.exit(1);
  });
