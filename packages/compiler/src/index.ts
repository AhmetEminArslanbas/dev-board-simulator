import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from '@sim/core';

export interface ArduinoCliOptions {
  cliPath: string;
  /** Holds cores, libraries and download cache (kept outside synced folders). */
  dataDir: string;
  /** Sketch + build cache. */
  workDir?: string;
  /**
   * Folder of the simulator's own ESP32 libraries (`packages/mcu-esp32/firmware/libraries`): each subfolder is passed
   * with `--library`, which outranks the core's bundled library of the same name (the simulated `WiFi`).
   */
  esp32LibrariesDir?: string;
  /**
   * Bundled arduino-cli data tree (`<seedDir>/data/packages/...`, staged by `tools/stage-arduino-seed.ps1`): a missing
   * core found here is copied instead of downloaded, so the AVR boards compile offline on a fresh install.
   */
  seedDir?: string;
}

/** Every file below `dir`, sorted (stable input for the cache hash). */
function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? listFiles(full) : [full];
    });
}

export interface CompilerDiagnostic {
  file: string;
  line: number;
  column: number;
  severity: 'error' | 'warning' | 'note';
  message: string;
}

/** Third-party board manager indexes; passed to arduino-cli through the environment so cores install by name. */
const BOARD_MANAGER_URLS = [
  'https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json',
  'https://espressif.github.io/arduino-esp32/package_esp32_index.json',
];

type ArtifactKind = 'hex' | 'uf2' | 'bin';

/** AVR cores produce Intel HEX, RP2040 a UF2 image, ESP32 a 4 MB merged flash image (what QEMU boots). */
const ESP32_LINK_FLAGS = '-Wl,--wrap=esp_wifi_start';
const artifactKind = (fqbn: string): ArtifactKind => (fqbn.startsWith('rp2040:') ? 'uf2' : fqbn.startsWith('esp32:') ? 'bin' : 'hex');
const ARTIFACT_FILES: Record<ArtifactKind, string> = {
  hex: 'sketch.ino.hex',
  uf2: 'sketch.ino.uf2',
  bin: 'sketch.ino.merged.bin',
};

export interface CompileResult {
  success: boolean;
  /** Intel HEX (AVR boards). */
  hex?: string;
  /** UF2 image (RP2040 boards). */
  uf2?: Uint8Array;
  /** Merged flash image (ESP32 boards). */
  bin?: Uint8Array;
  elfPath?: string;
  output: string;
  diagnostics: CompilerDiagnostic[];
  durationMs: number;
  cached: boolean;
  /** Flash / RAM usage line printed by arduino-cli. */
  sizeSummary?: string;
}

export interface CompileRequest {
  code: string;
  fqbn: string;
  /** Status lines for the UI (a board's first build compiles core and libraries; later builds are incremental). */
  onProgress?: (message: string) => void;
}

/** Concurrent compiles of one board use separate slots so each keeps its own incremental build folder. */
const MAX_SLOTS = 6;
const STALE_LOCK_MS = 20 * 60_000;
const OUT_MAX_AGE_MS = 7 * 24 * 3600_000;
const OUT_MAX_BYTES = 400 * 1024 * 1024;
const SLOT_NAME = /^[0-9a-f]{12}-\d+$/;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function dirBytes(dir: string): number {
  return listFiles(dir).reduce((sum, file) => sum + statSync(file).size, 0);
}

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export class ArduinoCli {
  readonly workDir: string;
  private libraryCache: { dirs: string[]; hash: string } | null = null;
  private cleaned = false;
  private librariesSeeded = false;
  private indexesChecked = false;

  constructor(readonly options: ArduinoCliOptions) {
    this.workDir = options.workDir ?? path.join(options.dataDir, 'work');
  }

  private get env(): NodeJS.ProcessEnv {
    const { dataDir } = this.options;
    return {
      ...process.env,
      ARDUINO_DIRECTORIES_DATA: path.join(dataDir, 'data'),
      ARDUINO_DIRECTORIES_DOWNLOADS: path.join(dataDir, 'staging'),
      ARDUINO_DIRECTORIES_USER: path.join(dataDir, 'user'),
      ARDUINO_UPDATER_ENABLE_NOTIFICATION: 'false',
      // arduino-cli splits list-valued env vars on spaces; a comma-joined value becomes one broken URL (404).
      ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS: BOARD_MANAGER_URLS.join(' '),
    };
  }

  run(args: string[], onOutput?: (chunk: string) => void): Promise<RunResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.options.cliPath, args, { env: this.env, windowsHide: true });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => {
        stdout += d;
        onOutput?.(String(d));
      });
      child.stderr.on('data', (d) => (stderr += d));
      child.on('error', reject);
      child.on('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
    });
  }

  async installedCores(): Promise<string[]> {
    const result = await this.run(['core', 'list', '--json']);
    const parsed = JSON.parse(result.stdout || '{}') as { platforms?: { id: string }[] };
    return (parsed.platforms ?? []).map((p) => p.id);
  }

  /** Installs the core on first use; `onProgress` receives human-readable status lines while it downloads. */
  async ensureCore(core: string, onProgress?: (message: string) => void): Promise<void> {
    if ((await this.installedCores()).includes(core)) return;
    if (this.seedCore(core) && (await this.installedCores()).includes(core)) return;
    onProgress?.(
      t(
        `${core} çekirdeği indiriliyor… (ilk kullanımda bir kez; birkaç yüz MB olabilir)\n`,
        `Downloading the ${core} core… (once, on first use; may be a few hundred MB)\n`,
      ),
    );
    await this.run(['core', 'update-index']);
    const lines = (chunk: string) =>
      chunk
        .split(/[\r\n]+/)
        .filter((l) => /^(Installing|Downloading|Configuring)/.test(l) && !/\d+(\.\d+)?%/.test(l))
        .forEach((l) => onProgress?.(`${l}\n`));
    const result = await this.run(['core', 'install', core], lines);
    if (result.code !== 0) throw new Error(`Core install failed for ${core}: ${result.stderr}`);
  }

  /** Copies the bundled data tree when it contains `core`; never overwrites files already in the data dir. */
  seedCore(core: string): boolean {
    const seedData = this.options.seedDir && path.join(this.options.seedDir, 'data');
    const [vendor, arch] = core.split(':');
    if (!seedData || !existsSync(path.join(seedData, 'packages', vendor, 'hardware', arch))) return false;
    cpSync(seedData, path.join(this.options.dataDir, 'data'), { recursive: true, force: false });
    return true;
  }

  /**
   * Copies bundled libraries (`<seedDir>/user/libraries/*`) the user folder lacks, once per process, so sketches using
   * the common libraries compile offline on a fresh install. Existing folders are never touched.
   */
  seedLibraries(): string[] {
    if (this.librariesSeeded) return [];
    this.librariesSeeded = true;
    const seedLibs = this.options.seedDir && path.join(this.options.seedDir, 'user', 'libraries');
    if (!seedLibs || !existsSync(seedLibs)) return [];
    const target = path.join(this.options.dataDir, 'user', 'libraries');
    const copied: string[] = [];
    for (const entry of readdirSync(seedLibs, { withFileTypes: true })) {
      if (!entry.isDirectory() || existsSync(path.join(target, entry.name))) continue;
      cpSync(path.join(seedLibs, entry.name), path.join(target, entry.name), { recursive: true, force: false });
      copied.push(entry.name);
    }
    return copied;
  }

  /**
   * arduino-cli prints "Error initializing instance: Loading index file …" into every compile while a board manager
   * index (`package_<name>_index.json`) is missing: fetch them once per process (best effort; offline it stays noisy).
   */
  async ensureBoardIndexes(): Promise<void> {
    if (this.indexesChecked) return;
    this.indexesChecked = true;
    const dataDir = path.join(this.options.dataDir, 'data');
    const files = ['package_index.json', ...BOARD_MANAGER_URLS.map((url) => url.slice(url.lastIndexOf('/') + 1))];
    if (files.every((file) => existsSync(path.join(dataDir, file)))) return;
    await this.run(['core', 'update-index']);
  }

  /**
   * `lib install` needs the library index, which a fresh data dir does not have (only `core update-index` ran, if
   * anything): fetch it first when missing, and refresh it once when an install still fails (stale index).
   */
  async installLibrary(name: string): Promise<RunResult> {
    const index = path.join(this.options.dataDir, 'data', 'library_index.json');
    if (!existsSync(index)) await this.run(['lib', 'update-index']);
    const first = await this.run(['lib', 'install', name]);
    if (first.code === 0) return first;
    const update = await this.run(['lib', 'update-index']);
    if (update.code !== 0) return { ...first, stderr: `${first.stderr}\n${update.stderr}`.trim() };
    return this.run(['lib', 'install', name]);
  }

  /** Simulator libraries for this board and a hash of their contents (a changed library must not hit the cache). */
  private extraLibraries(fqbn: string): { dirs: string[]; hash: string } {
    const root = this.options.esp32LibrariesDir;
    if (!fqbn.startsWith('esp32:') || !root || !existsSync(root)) return { dirs: [], hash: '' };
    if (this.libraryCache) return this.libraryCache;
    const dirs = readdirSync(root)
      .map((name) => path.join(root, name))
      .filter((dir) => statSync(dir).isDirectory())
      .sort();
    const digest = createHash('sha1');
    for (const file of dirs.flatMap(listFiles)) digest.update(path.relative(root, file)).update('\0').update(readFileSync(file));
    this.libraryCache = { dirs, hash: digest.digest('hex') };
    return this.libraryCache;
  }

  /** Claims a free slot (atomic `mkdir` lock) for this board key; locks left by crashed processes are broken. */
  private async acquireSlot(key: string): Promise<{ name: string; release: () => Promise<void> }> {
    const locks = path.join(this.workDir, 'locks');
    await mkdir(locks, { recursive: true });
    for (;;) {
      for (let slot = 0; slot < MAX_SLOTS; slot++) {
        const name = `${key}-${slot}`;
        const lock = path.join(locks, name);
        try {
          await mkdir(lock);
          return { name, release: () => rm(lock, { recursive: true, force: true }) };
        } catch {
          if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > STALE_LOCK_MS) rmSync(lock, { recursive: true, force: true });
        }
      }
      await sleep(500);
    }
  }

  /** Once per process: drops build/sketch folders of the old per-hash layout and trims `out/` by age and size. */
  private cleanWorkDir(): void {
    if (this.cleaned) return;
    this.cleaned = true;
    try {
      for (const sub of ['sketches', 'build', 'out-slots']) {
        const root = path.join(this.workDir, sub);
        if (!existsSync(root)) continue;
        for (const name of readdirSync(root)) if (!SLOT_NAME.test(name)) rmSync(path.join(root, name), { recursive: true, force: true });
      }
      const outRoot = path.join(this.workDir, 'out');
      if (!existsSync(outRoot)) return;
      const entries = readdirSync(outRoot)
        .map((name) => ({ dir: path.join(outRoot, name), mtime: statSync(path.join(outRoot, name)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      let total = 0;
      for (const entry of entries) {
        total += dirBytes(entry.dir);
        if (Date.now() - entry.mtime > OUT_MAX_AGE_MS || total > OUT_MAX_BYTES) rmSync(entry.dir, { recursive: true, force: true });
      }
    } catch {
      // cleanup is best effort; a locked file must not fail the compile
    }
  }

  async compile(request: CompileRequest): Promise<CompileResult> {
    const started = Date.now();
    this.cleanWorkDir();
    const libraries = this.extraLibraries(request.fqbn);
    const flags = libraries.dirs.length ? ESP32_LINK_FLAGS : '';
    const boardKey = createHash('sha1').update(request.fqbn).update('\0').update(libraries.hash).update(flags).digest('hex').slice(0, 12);
    const hash = createHash('sha1').update(boardKey).update('\0').update(request.code).digest('hex').slice(0, 16);
    // `out/<hash>` caches finished artifacts by content; build folders are per board+slot so objects are reused between edits.
    const cacheDir = path.join(this.workDir, 'out', hash);
    const kind = artifactKind(request.fqbn);
    const cachedArtifact = path.join(cacheDir, ARTIFACT_FILES[kind]);
    const cachedElf = path.join(cacheDir, 'sketch.ino.elf');
    const readArtifact = async (): Promise<Pick<CompileResult, ArtifactKind>> =>
      kind === 'hex' ? { hex: await readFile(cachedArtifact, 'utf8') } : { [kind]: new Uint8Array(await readFile(cachedArtifact)) };

    if (existsSync(cachedArtifact)) {
      utimesSync(cacheDir, new Date(), new Date());
      return {
        success: true,
        ...(await readArtifact()),
        elfPath: cachedElf,
        output: '',
        diagnostics: [],
        durationMs: Date.now() - started,
        cached: true,
      };
    }

    const slot = await this.acquireSlot(boardKey);
    try {
      const sketchDir = path.join(this.workDir, 'sketches', slot.name, 'sketch');
      const buildDir = path.join(this.workDir, 'build', slot.name);
      const outDir = path.join(this.workDir, 'out-slots', slot.name);
      const artifactPath = path.join(outDir, ARTIFACT_FILES[kind]);
      const elfPath = path.join(outDir, 'sketch.ino.elf');
      request.onProgress?.(
        existsSync(buildDir)
          ? t('Derleniyor (artımlı, yalnız değişen dosyalar)…\n', 'Compiling (incremental, changed files only)…\n')
          : t(
              'İlk derleme: çekirdek ve kütüphaneler derleniyor; bu kart için sonraki derlemeler çok daha hızlı olacak…\n',
              'First build: compiling the core and libraries; later builds for this board will be much faster…\n',
            ),
      );
      await mkdir(sketchDir, { recursive: true });
      await mkdir(outDir, { recursive: true });
      await rm(artifactPath, { force: true }); // a leftover image must never pass for this build's output
      await rm(elfPath, { force: true });
      await writeFile(path.join(sketchDir, 'sketch.ino'), request.code, 'utf8');

      const result = await this.run([
        'compile',
        '--fqbn',
        request.fqbn,
        '--build-path',
        buildDir,
        '--output-dir',
        outDir,
        '--warnings',
        'default',
        ...libraries.dirs.flatMap((dir) => ['--library', dir]),
        // The core's ESP_NOW class calls esp_wifi_start(); the simulator's WiFi library answers it instead of the real driver.
        ...(flags ? ['--build-property', `compiler.c.elf.extra_flags=${flags}`] : []),
        sketchDir,
      ]);
      const output = `${result.stdout}\n${result.stderr}`.trim();
      const diagnostics = parseDiagnostics(output);
      const success = result.code === 0 && existsSync(artifactPath);
      if (success) {
        await mkdir(cacheDir, { recursive: true });
        await copyFile(artifactPath, cachedArtifact);
        if (existsSync(elfPath)) await copyFile(elfPath, cachedElf);
      }
      return {
        success,
        ...(success ? await readArtifact() : {}),
        elfPath: success && existsSync(cachedElf) ? cachedElf : undefined,
        output,
        diagnostics,
        durationMs: Date.now() - started,
        cached: false,
        sizeSummary: /Sketch uses[^\n]*\n[^\n]*/.exec(output)?.[0],
      };
    } finally {
      await slot.release();
    }
  }
}

/** Header → Arduino Library Manager name for common module libraries. */
export const KNOWN_LIBRARIES: Record<string, string> = {
  'LiquidCrystal_I2C.h': 'LiquidCrystal I2C',
  'LiquidCrystal.h': 'LiquidCrystal',
  'DHT.h': 'DHT sensor library',
  'Adafruit_Sensor.h': 'Adafruit Unified Sensor',
  'Adafruit_SSD1306.h': 'Adafruit SSD1306',
  'Adafruit_GFX.h': 'Adafruit GFX Library',
  'OneWire.h': 'OneWire',
  'DallasTemperature.h': 'DallasTemperature',
  'RF24.h': 'RF24',
  'nRF24L01.h': 'RF24',
  'MFRC522.h': 'MFRC522',
  'TinyGPS++.h': 'TinyGPSPlus',
  'TinyGPSPlus.h': 'TinyGPSPlus',
  'Adafruit_NeoPixel.h': 'Adafruit NeoPixel',
  'FastLED.h': 'FastLED',
  'Adafruit_BME280.h': 'Adafruit BME280 Library',
  'Adafruit_BMP280.h': 'Adafruit BMP280 Library',
  'Adafruit_MPU6050.h': 'Adafruit MPU6050',
  'MPU6050.h': 'MPU6050',
  'MPU6050_light.h': 'MPU6050_light',
  'Adafruit_ADS1X15.h': 'Adafruit ADS1X15',
  'RTClib.h': 'RTClib',
  'Keypad.h': 'Keypad',
  'LedControl.h': 'LedControl',
  'MD_MAX72xx.h': 'MD_MAX72XX',
  'MD_MAX72XX.h': 'MD_MAX72XX',
  'Adafruit_ILI9341.h': 'Adafruit ILI9341',
  'TM1637Display.h': 'TM1637',
  'HX711.h': 'HX711 Arduino Library',
  'IRremote.h': 'IRremote',
  'IRremote.hpp': 'IRremote',
  'AccelStepper.h': 'AccelStepper',
  'LoRa.h': 'LoRa',
  'RCSwitch.h': 'rc-switch',
  'NewPing.h': 'NewPing',
  'Encoder.h': 'Encoder',
  'Servo.h': 'Servo',
  'Stepper.h': 'Stepper',
  'SD.h': 'SD',
};

const MISSING_HEADER_RE = /fatal error: ([\w+.\-/]+\.h(?:pp)?): No such file or directory/;

export interface CompileWithLibrariesResult extends CompileResult {
  installedLibraries: string[];
}

/**
 * Compiles; when a header is missing, installs the matching library (with its dependencies) and retries.
 */
export async function compileWithLibraries(
  cli: ArduinoCli,
  request: CompileRequest,
  onInstall?: (library: string) => void,
): Promise<CompileWithLibrariesResult> {
  const installed: string[] = [];
  const tried = new Set<string>();
  cli.seedLibraries();
  await cli.ensureBoardIndexes();
  for (;;) {
    const result = await cli.compile(request);
    const header = MISSING_HEADER_RE.exec(result.output)?.[1];
    if (result.success || !header) return { ...result, installedLibraries: installed };
    const library = KNOWN_LIBRARIES[path.basename(header)] ?? path.basename(header).replace(/\.h(pp)?$/, '');
    if (tried.has(library) || tried.size >= 6) return { ...result, installedLibraries: installed };
    tried.add(library);
    onInstall?.(library);
    const install = await cli.installLibrary(library);
    if (install.code !== 0) {
      return {
        ...result,
        output: `${result.output}

${t(`"${library}" kütüphanesi otomatik kurulamadı:`, `Could not install the "${library}" library automatically:`)}
${install.stderr || install.stdout}`,
        installedLibraries: installed,
      };
    }
    installed.push(library);
  }
}

const DIAGNOSTIC_RE = /^(.*?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/gm;

export function parseDiagnostics(output: string): CompilerDiagnostic[] {
  const diagnostics: CompilerDiagnostic[] = [];
  for (const m of output.matchAll(DIAGNOSTIC_RE)) {
    diagnostics.push({
      file: path.basename(m[1]),
      line: Number(m[2]),
      column: Number(m[3]),
      severity: m[4] === 'fatal error' ? 'error' : (m[4] as CompilerDiagnostic['severity']),
      message: m[5],
    });
  }
  return diagnostics;
}

/** Locates the bundled arduino-cli: repo `tools/` in development, `resources/` in a packaged app. */
export function defaultCliOptions(resourcesPath?: string): ArduinoCliOptions {
  const exe = process.platform === 'win32' ? 'arduino-cli.exe' : 'arduino-cli';
  let moduleDir: string | undefined;
  try {
    moduleDir = path.dirname(fileURLToPath(import.meta.url));
  } catch {
    moduleDir = undefined; // CommonJS bundle (Electron main): rely on the other candidates
  }
  const candidates = [
    resourcesPath && path.join(resourcesPath, 'arduino-cli', exe),
    moduleDir && path.resolve(moduleDir, '../../../tools/arduino-cli', exe),
    path.resolve(process.cwd(), 'tools/arduino-cli', exe),
    path.resolve(process.cwd(), '../../tools/arduino-cli', exe),
  ].filter((p): p is string => !!p);
  const cliPath = candidates.find((p) => existsSync(p)) ?? exe;
  const esp32LibrariesDir = [
    resourcesPath && path.join(resourcesPath, 'esp32-libraries'),
    moduleDir && path.resolve(moduleDir, '../../mcu-esp32/firmware/libraries'),
    path.resolve(process.cwd(), 'packages/mcu-esp32/firmware/libraries'),
    path.resolve(process.cwd(), '../../packages/mcu-esp32/firmware/libraries'),
  ].find((p): p is string => !!p && existsSync(p));
  const seedDir = [resourcesPath && path.join(resourcesPath, 'arduino-seed'), moduleDir && path.resolve(moduleDir, '../../../tools/arduino-seed')].find(
    (p): p is string => !!p && existsSync(p),
  );
  const base =
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local')
      : path.join(os.homedir(), '.local', 'share');
  return { cliPath, dataDir: path.join(base, 'arduino-sim'), esp32LibrariesDir, seedDir };
}
