import { contextBridge, ipcRenderer } from 'electron';
import { DesktopApi, Esp32Event, IPC, LOCALES_ARG } from '../shared/api';

const api: DesktopApi = {
  compile: (code, fqbn) => ipcRenderer.invoke(IPC.compile, code, fqbn),
  onCompileProgress: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, message: string) => listener(message);
    ipcRenderer.on(IPC.compileProgress, handler);
    return () => void ipcRenderer.removeListener(IPC.compileProgress, handler);
  },
  listExamples: () => ipcRenderer.invoke(IPC.listExamples),
  loadExample: (id) => ipcRenderer.invoke(IPC.loadExample, id),
  openProject: () => ipcRenderer.invoke(IPC.openProject),
  saveProject: (project, path) => ipcRenderer.invoke(IPC.saveProject, project, path),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  esp32Command: (boardId, command) => ipcRenderer.send(IPC.esp32Command, boardId, command),
  onEsp32Event: (listener) => {
    const handler = (_e: Electron.IpcRendererEvent, event: Esp32Event) => listener(event);
    ipcRenderer.on(IPC.esp32Event, handler);
    return () => void ipcRenderer.removeListener(IPC.esp32Event, handler);
  },
  setLang: (lang) => ipcRenderer.send(IPC.setLang, lang),
  systemLocales: (process.argv.find((a) => a.startsWith(LOCALES_ARG)) ?? LOCALES_ARG).slice(LOCALES_ARG.length).split(',').filter(Boolean),
};

contextBridge.exposeInMainWorld('api', api);
