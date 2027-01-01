/*
 * YEH FILE KYA KARTI HAI: POS page ko desktop app se jodta hai. Page ke liye teen kaam: print (bill
 *   ya KOT print karna), setStations (kitchen stations ke naam batana) aur openSettings (settings
 *   kholna).
 */

import { contextBridge, ipcRenderer } from 'electron';

// What the POS page can ask of the desktop app. The web app checks for
// window.rizzotoDesktop and falls back to the browser print dialog without it.
contextBridge.exposeInMainWorld('rizzotoDesktop', {
  print: (html: string, kind: 'bill' | 'kot', station?: string) =>
    ipcRenderer.invoke('print', html, kind, station),
  setStations: (names: string[]) => ipcRenderer.send('stations', names),
  openSettings: () => ipcRenderer.send('open-settings'),
});
