import type { CompileResult } from '@sim/compiler';
import type { Lang } from '@sim/core';
import type { Esp32Machine, Esp32StartOptions } from '@sim/mcu-esp32';
import type { ProjectDef } from '@sim/project';

export interface ExampleInfo {
  id: string;
  title: string;
  category: string;
  difficulty: string;
}

export interface OpenedProject {
  path: string | null;
  project: ProjectDef;
}

/** What an ESP32 board asks the Electron main process to do with its QEMU process (the worker cannot spawn one). */
export type Esp32Command =
  | { op: 'start'; session: number; firmware: Uint8Array; machine: Esp32Machine; options: Esp32StartOptions }
  | { op: 'write' | 'bridge'; bytes: Uint8Array }
  | { op: 'pause' | 'resume' | 'stop' };

/** `session` echoes the start command, so events of a replaced QEMU process can be dropped. */
export type Esp32Event = { boardId: string; session: number } & (
  | { kind: 'serial' | 'bridge'; bytes: Uint8Array }
  | { kind: 'status'; bridge: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'network'; webPort: number }
);

/** API exposed by the preload script on `window.api`. */
export interface DesktopApi {
  compile(code: string, fqbn: string): Promise<CompileResult>;
  /** Status lines while a compile prepares its toolchain (e.g. the first-use Pico core download); returns an unsubscribe function. */
  onCompileProgress(listener: (message: string) => void): () => void;
  listExamples(): Promise<ExampleInfo[]>;
  loadExample(id: string): Promise<OpenedProject>;
  openProject(): Promise<OpenedProject | null>;
  saveProject(project: ProjectDef, path: string | null): Promise<string | null>;
  esp32Command(boardId: string, command: Esp32Command): void;
  /** Writes text to the system clipboard (works without window focus, unlike navigator.clipboard). */
  copyText(text: string): Promise<void>;
  /** Serial bytes, GPIO bridge frames and errors of the QEMU processes; returns an unsubscribe function. */
  onEsp32Event(listener: (event: Esp32Event) => void): () => void;
  /** OS language/region tags (e.g. "tr-TR", "en-US"), used to pick the UI language on first start. */
  systemLocales: string[];
  /** Tells the main process which UI language the renderer uses (dialogs, example overlays). */
  setLang(lang: Lang): void;
}

/** Renderer command-line switch carrying the OS locales from main to preload. */
export const LOCALES_ARG = '--sim-locales=';

export const IPC = {
  compile: 'sim:compile',
  compileProgress: 'sim:compile-progress',
  listExamples: 'sim:list-examples',
  loadExample: 'sim:load-example',
  openProject: 'sim:open-project',
  saveProject: 'sim:save-project',
  setLang: 'sim:set-lang',
  esp32Command: 'sim:esp32-command',
  esp32Event: 'sim:esp32-event',
  copyText: 'sim:copy-text',
} as const;
