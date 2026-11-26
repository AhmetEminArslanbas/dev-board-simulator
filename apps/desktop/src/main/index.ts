import { BrowserWindow, app, clipboard, dialog, ipcMain, shell } from 'electron';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ArduinoCli, compileWithLibraries, defaultCliOptions } from '@sim/compiler';
import type { ProjectDef } from '@sim/project';
import { loadProjectDir, saveProjectDir } from '@sim/project/node';
import { getLang, isLang, setLang, t } from '@sim/core';
import { ExampleInfo, IPC, LOCALES_ARG, OpenedProject } from '../shared/api';

/** Every OS language/region hint Electron exposes; the renderer picks Turkish if any of them is Turkish. */
function systemLocales(): string[] {
  const tags = [...app.getPreferredSystemLanguages(), app.getSystemLocale(), app.getLocale()];
  return [...new Set(tags.filter(Boolean))];
}
import { registerEsp32Ipc } from './esp32-manager';

const LOCAL_WEB_URL = /^http:\/\/127\.0\.0\.1:\d+\/[^\s]*$/;

const cli = new ArduinoCli(defaultCliOptions(app.isPackaged ? process.resourcesPath : undefined));

function examplesDir(): string {
  const candidates = [
    path.join(process.resourcesPath, 'examples'),
    path.resolve(app.getAppPath(), '../../examples'),
    path.resolve(process.cwd(), 'examples'),
    path.resolve(process.cwd(), '../../examples'),
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

function registerIpc(): void {
  // Compiles are serialized: arduino-cli is CPU heavy and the user only edits one sketch at a time.
  let compileChain: Promise<unknown> = Promise.resolve();
  ipcMain.handle(IPC.compile, (e, code: string, fqbn: string) => {
    const job = compileChain.then(async () => {
      await cli.ensureCore(fqbn.split(':').slice(0, 2).join(':'), (message) => e.sender.send(IPC.compileProgress, message));
      return compileWithLibraries(cli, { code, fqbn, onProgress: (message) => e.sender.send(IPC.compileProgress, message) });
    });
    compileChain = job.catch(() => undefined);
    return job;
  });

  ipcMain.on(IPC.setLang, (_e, lang: unknown) => {
    if (isLang(lang)) setLang(lang);
  });
  ipcMain.handle(IPC.copyText, (_e, text: string) => clipboard.writeText(String(text)));
  ipcMain.handle(IPC.listExamples, (): ExampleInfo[] => {
    const dir = examplesDir();
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(path.join(dir, d.name, 'diagram.json')))
      .map((d) => {
        const readLines = (file: string): string[] =>
          existsSync(file) ? readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/) : [];
        const lines = readLines(path.join(dir, d.name, 'README.md'));
        // Category/difficulty stay the Turkish keys (the renderer translates them); only the title is localized.
        const local = getLang() === 'en' ? readLines(path.join(dir, d.name, 'en', 'README.md')) : [];
        const heading = local[0] || lines[0];
        const title = heading ? heading.replace(/^#\s*/, '').trim() : d.name;
        const meta = (key: string): string | undefined =>
          lines.slice(1, 4).find((l) => l.toLowerCase().startsWith(`${key}:`))?.slice(key.length + 1).trim();
        return { id: d.name, title, category: meta('kategori') ?? 'Diğer', difficulty: meta('zorluk') ?? '' };
      });
  });

  ipcMain.handle(IPC.loadExample, (_e, id: string): OpenedProject => {
    const dir = path.join(examplesDir(), path.basename(id));
    return { path: null, project: loadProjectDir(dir, getLang() === 'en' ? path.join(dir, 'en') : undefined) };
  });

  ipcMain.handle(IPC.openProject, async (): Promise<OpenedProject | null> => {
    const result = await dialog.showOpenDialog({ title: t('Proje klasörü aç', 'Open project folder'), properties: ['openDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    const dir = result.filePaths[0];
    if (!existsSync(path.join(dir, 'diagram.json'))) throw new Error(t('Bu klasörde diagram.json yok.', 'This folder has no diagram.json.'));
    return { path: dir, project: loadProjectDir(dir) };
  });

  ipcMain.handle(IPC.saveProject, async (_e, project: ProjectDef, target: string | null) => {
    let dir = target;
    if (!dir) {
      const result = await dialog.showOpenDialog({
        title: t('Projeyi kaydetmek için klasör seç', 'Choose a folder to save the project'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || !result.filePaths[0]) return null;
      dir = result.filePaths[0];
    }
    await saveProjectDir(dir, project);
    return dir;
  });
}

/**
 * Headless visual self-test: SIM_AUTOTEST=<png path> renders the app in a hidden window, optionally runs the
 * steps in SIM_AUTOTEST_SCRIPT (JS evaluated in the renderer, may return a promise), saves a screenshot, quits.
 */
async function runAutotest(win: BrowserWindow, output: string): Promise<void> {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await wait(Number(process.env.SIM_AUTOTEST_DELAY ?? 2500));
  const script = process.env.SIM_AUTOTEST_SCRIPT;
  if (script) {
    try {
      const result = await win.webContents.executeJavaScript(script, true);
      if (result !== undefined) console.log('[autotest]', JSON.stringify(result));
    } catch (err) {
      console.log('[autotest] script error', err);
    }
  }
  // Hidden windows may not repaint on their own; force a fresh frame before capturing.
  win.webContents.invalidate();
  await wait(300);
  const image = await win.webContents.capturePage();
  const { writeFileSync } = await import('node:fs');
  writeFileSync(output, image.toPNG());
  console.log('[autotest] saved', output);
  app.quit();
}

function createWindow(): void {
  const autotest = process.env.SIM_AUTOTEST;
  const win = new BrowserWindow({
    show: !autotest,
    // Autotest: painted normally but off-screen, never focused and absent from the taskbar.
    ...(autotest ? { x: -4000, y: 0, skipTaskbar: true, focusable: false } : {}),
    width: 1500,
    height: 920,
    minWidth: 1000,
    minHeight: 640,
    title: t('Geliştirici Kart Simülatörü', 'Dev Board Simulator'),
    backgroundColor: '#1e1f24',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      backgroundThrottling: !autotest,
      additionalArguments: [`${LOCALES_ARG}${systemLocales().join(',')}`],
    },
  });
  if (autotest) {
    win.webContents.on('console-message', (_e, _level, message) => console.log('[renderer]', message));
    win.once('ready-to-show', () => win.showInactive());
    win.webContents.once('did-finish-load', () => void runAutotest(win, autotest));
  }
  // Only the boards' forwarded web servers may leave the app, and they open in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (LOCAL_WEB_URL.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL);
  else win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

// Buzzers start sounding long after the click that ran the sketch; don't let Chromium keep audio suspended.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  registerIpc();
  registerEsp32Ipc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
