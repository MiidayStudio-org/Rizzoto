/*
 * YEH FILE KYA KARTI HAI: Desktop app ki settings file padhna aur save karna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - file: settings file ka path deta hai
 * - loadConfig: settings padhta hai; file na ho to default deta hai
 * - saveConfig: settings save karta hai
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
  startWithWindows: boolean;
};

const DEFAULTS: Config = {
  cloudUrl: '',
  port: 7400,
  tlsCertPath: '',
  tlsKeyPath: '',
  billPrinter: '',
  kotPrinter: '',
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

/** "pos.example.com" -> "https://pos.example.com", without a trailing slash. */
export function cleanUrl(input: string) {
  const value = input.trim();
  if (!value) return '';
  const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  return url.origin;
}
