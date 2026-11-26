import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ProjectDef, isBoardType } from './index';

/** Windows editors (Notepad, PowerShell) often prepend a UTF-8 BOM, which JSON.parse rejects. */
const readText = (file: string): string => readFileSync(file, 'utf8').replace(/^﻿/, '');

/** Reads `diagram.json` plus `<boardId>.ino` (or `sketch.ino`) from a project folder; sketches in `overlayDir` (e.g. a translated `en/`) win. */
export function loadProjectDir(dir: string, overlayDir?: string): ProjectDef {
  const project = JSON.parse(readText(path.join(dir, 'diagram.json'))) as ProjectDef;
  project.sketches ??= {};
  const boards = project.parts.filter((p) => isBoardType(p.type));
  for (const part of boards) {
    if (project.sketches[part.id]) continue;
    const candidates = [`${part.id}.ino`, ...(boards.length === 1 ? ['sketch.ino'] : [])];
    const dirs = overlayDir ? [overlayDir, dir] : [dir];
    const file = dirs.flatMap((d) => candidates.map((f) => path.join(d, f))).find((f) => existsSync(f));
    if (file) project.sketches[part.id] = readText(file);
  }
  return project;
}

/** Writes the project as `diagram.json` + one `.ino` per board (`sketch.ino` for single-board projects). */
export async function saveProjectDir(dir: string, project: ProjectDef): Promise<void> {
  await mkdir(dir, { recursive: true });
  const boards = project.parts.filter((p) => isBoardType(p.type));
  for (const board of boards) {
    const code = project.sketches[board.id];
    if (code === undefined) continue;
    const file = boards.length === 1 ? 'sketch.ino' : `${board.id}.ino`;
    await writeFile(path.join(dir, file), code, 'utf8');
  }
  const diagram: ProjectDef = { ...project, sketches: {} };
  await writeFile(path.join(dir, 'diagram.json'), `${JSON.stringify(diagram, null, 2)}\n`, 'utf8');
}
