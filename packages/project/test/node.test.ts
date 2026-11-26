import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addPart, addWire, newProject } from '@sim/project';
import { loadProjectDir, saveProjectDir } from '@sim/project/node';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('project folder save/load', () => {
  it('round-trips a single-board project as diagram.json + sketch.ino', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'sim-proj-'));
    dirs.push(dir);
    let p = addPart(newProject('arduino-uno'), { type: 'led', x: 300, y: 10, rotate: 90, props: { color: 'blue' } });
    p = addWire(p, { from: 'uno.13', to: 'led1.A', points: [[100, -40]] });
    p = { ...p, sketches: { uno: 'void setup(){}\nvoid loop(){}\n' } };
    await saveProjectDir(dir, p);
    expect(readdirSync(dir).sort()).toEqual(['diagram.json', 'sketch.ino']);
    expect(loadProjectDir(dir)).toEqual(p);
  });

  it('uses one <id>.ino per board when there are several boards', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'sim-proj-'));
    dirs.push(dir);
    const p = addPart(newProject('arduino-uno'), { type: 'arduino-nano', x: 400, y: 0 });
    await saveProjectDir(dir, p);
    expect(readdirSync(dir).sort()).toEqual(['diagram.json', 'nano.ino', 'uno.ino']);
    expect(Object.keys(loadProjectDir(dir).sketches).sort()).toEqual(['nano', 'uno']);
  });
});
