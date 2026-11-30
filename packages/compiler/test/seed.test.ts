import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ArduinoCli } from '../src';

const temps: string[] = [];
const temp = (): string => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sim-seed-'));
  temps.push(dir);
  return dir;
};

afterEach(() => temps.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function makeSeed(): string {
  const seed = temp();
  const platform = path.join(seed, 'data', 'packages', 'arduino', 'hardware', 'avr', '1.8.8');
  mkdirSync(platform, { recursive: true });
  writeFileSync(path.join(platform, 'installed.json'), '{}');
  writeFileSync(path.join(seed, 'data', 'package_index.json'), 'seed');
  return seed;
}

describe('ArduinoCli.seedCore', () => {
  it('copies a bundled core into the data dir without overwriting existing files', () => {
    const seedDir = makeSeed();
    const dataDir = temp();
    mkdirSync(path.join(dataDir, 'data'), { recursive: true });
    writeFileSync(path.join(dataDir, 'data', 'package_index.json'), 'newer');
    const cli = new ArduinoCli({ cliPath: 'arduino-cli', dataDir, seedDir });

    expect(cli.seedCore('arduino:avr')).toBe(true);
    expect(readFileSync(path.join(dataDir, 'data', 'packages', 'arduino', 'hardware', 'avr', '1.8.8', 'installed.json'), 'utf8')).toBe('{}');
    expect(readFileSync(path.join(dataDir, 'data', 'package_index.json'), 'utf8')).toBe('newer');
  });

  it('does nothing for a core the seed does not contain or without a seed', () => {
    const dataDir = temp();
    expect(new ArduinoCli({ cliPath: 'arduino-cli', dataDir, seedDir: makeSeed() }).seedCore('esp32:esp32')).toBe(false);
    expect(new ArduinoCli({ cliPath: 'arduino-cli', dataDir }).seedCore('arduino:avr')).toBe(false);
  });
});

describe('ArduinoCli.seedLibraries', () => {
  it('copies missing bundled libraries once and keeps the user copies', () => {
    const seedDir = temp();
    for (const lib of ['DHT_sensor_library', 'Servo']) {
      mkdirSync(path.join(seedDir, 'user', 'libraries', lib), { recursive: true });
      writeFileSync(path.join(seedDir, 'user', 'libraries', lib, 'library.properties'), 'seed');
    }
    const dataDir = temp();
    mkdirSync(path.join(dataDir, 'user', 'libraries', 'Servo'), { recursive: true });
    writeFileSync(path.join(dataDir, 'user', 'libraries', 'Servo', 'library.properties'), 'user');
    const cli = new ArduinoCli({ cliPath: 'arduino-cli', dataDir, seedDir });

    expect(cli.seedLibraries()).toEqual(['DHT_sensor_library']);
    expect(readFileSync(path.join(dataDir, 'user', 'libraries', 'Servo', 'library.properties'), 'utf8')).toBe('user');
    expect(cli.seedLibraries()).toEqual([]);
  });
});

describe('ArduinoCli.installLibrary', () => {
  class FakeCli extends ArduinoCli {
    calls: string[] = [];
    constructor(dataDir: string, private readonly failFirstInstall: boolean) {
      super({ cliPath: 'arduino-cli', dataDir });
    }
    override async run(args: string[]) {
      this.calls.push(args.join(' '));
      const fail = args[1] === 'install' && this.failFirstInstall && this.calls.filter((c) => c.startsWith('lib install')).length === 1;
      return { code: fail ? 1 : 0, stdout: '', stderr: fail ? 'library not found' : '' };
    }
  }

  it('fetches the library index first on a fresh data dir', async () => {
    const cli = new FakeCli(temp(), false);
    expect((await cli.installLibrary('DHT sensor library')).code).toBe(0);
    expect(cli.calls).toEqual(['lib update-index', 'lib install DHT sensor library']);
  });

  it('refreshes the index and retries once when the install fails', async () => {
    const dataDir = temp();
    mkdirSync(path.join(dataDir, 'data'), { recursive: true });
    writeFileSync(path.join(dataDir, 'data', 'library_index.json'), '{}');
    const cli = new FakeCli(dataDir, true);
    expect((await cli.installLibrary('Servo')).code).toBe(0);
    expect(cli.calls).toEqual(['lib install Servo', 'lib update-index', 'lib install Servo']);
  });
});