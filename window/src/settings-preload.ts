/*
 * YEH FILE KYA KARTI HAI: Settings window ko desktop app se jodta hai: settings padhna aur save
 *   karna (load, save), printers, testPrint, sync (syncNow, retry, dismiss) aur update (checkUpdate,
 *   installUpdate). onStatus aur onUpdate naya haal dete hain.
 */

import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('rizzoto', {
  load: () => ipcRenderer.invoke('settings:load'),
  save: (config: unknown) => ipcRenderer.invoke('settings:save', config),
  printers: () => ipcRenderer.invoke('settings:printers'),
  testPrint: (kind: 'bill' | 'kot', station?: string) =>
    ipcRenderer.invoke('settings:test-print', kind, station),
  syncNow: () => ipcRenderer.invoke('hub:sync'),
  retry: (seq: number) => ipcRenderer.invoke('hub:retry', seq),
  dismiss: (seq: number) => ipcRenderer.invoke('hub:dismiss', seq),
  onStatus: (fn: (status: unknown) => void) => {
    ipcRenderer.on('hub:status', (_e, status) => fn(status));
  },
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (fn: (update: unknown) => void) => {
    ipcRenderer.on('update:status', (_e, update) => fn(update));
  },
});
