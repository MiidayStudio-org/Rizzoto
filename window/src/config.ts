/*
 * YEH FILE KYA KARTI HAI: Desktop app ki settings file padhna aur save karna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - file: settings file ka path deta hai
 * - loadConfig: settings padhta hai; file na ho to default deta hai
 * - saveConfig: settings save karta hai
 * - printerFor: bill ya station ke KOT ke liye sahi printer chunta hai
 * - cleanUrl: server ka address sahi format mein karta hai
 */

import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

export type Config = {
  cloudUrl: string;
  port: number;
  tlsCertPath: string;
  tlsKeyPath: string;
  billPrinter: string;
  kotPrinter: string;
  /** kitchen stations the POS told us about, and the printer each one has of its own */
  stations: string[];
  stationPrinters: Record<string, string>;
  startWithWindows: boolean;
};

const DEFAULTS: Config = {
  cloudUrl: '',
  port: 7400,
  tlsCertPath: '',
  tlsKeyPath: '',
  billPrinter: '',
  kotPrinter: '',
  stations: [],
  stationPrinters: {},
  startWithWindows: true,
};

const file = () => path.join(app.getPath('userData'), 'config.json');

export function loadConfig(): Config {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveConfig(config: Config) {
  fs.writeFileSync(file(), JSON.stringify(config, null, 2));
}

/** Kitchen tickets go to their station's printer, or to the shared kitchen printer. */
export function printerFor(config: Config, kind: 'bill' | 'kot', station?: string) {
  if (kind === 'bill') return config.billPrinter;
  const own = station && Object.hasOwn(config.stationPrinters, station);
  return (own && config.stationPrinters[station]) || config.kotPrinter;
}

/** "pos.example.com" -> "https://pos.example.com", without a trailing slash. */
export function cleanUrl(input: string) {
  const value = input.trim();
  if (!value) return '';
  const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  return url.origin;
}
