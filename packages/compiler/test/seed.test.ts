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
