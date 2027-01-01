/*
 * YEH FILE KYA KARTI HAI: POS, kitchen, lock aur guest menu ki bhasha: English ya Hindi. Bill aur KOT
 *   hamesha English mein chhapte hain.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - t: English text ka chuni hui bhasha mein roop deta hai
 * - useLang: abhi ki bhasha aur use badalne ka tarika deta hai
 * - setLang: bhasha badalta hai aur is device par yaad rakhta hai
 * - loadLang: is device par yaad rakhi bhasha lagata hai
 * - apply: bhasha badalkar saari screens ko batata hai
 * - subscribe: bhasha badalne par screen ko khabar deta hai
 */

'use client';

import { useSyncExternalStore } from 'react';
import { HINDI } from './lang-hi';

export type Lang = 'en' | 'hi';

const KEY = 'lang';
// English until the page has started, to match what the server rendered
let lang: Lang = 'en';
const listeners = new Set<() => void>();

/** The text in the chosen language; {0}, {1}… are replaced by `values`. */
export function t(text: string, ...values: unknown[]) {
  const found = lang === 'hi' && Object.hasOwn(HINDI, text) ? HINDI[text] : text;
  return values.length ? found.replace(/\{(\d)\}/g, (_, i) => String(values[i] ?? '')) : found;
}

export function useLang() {
  const current = useSyncExternalStore(
    subscribe,
    () => lang,
    () => 'en' as Lang,
  );
  return { lang: current, setLang };
}

function setLang(next: Lang) {
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // private window: lasts until the page is closed
  }
  apply(next);
}

export function loadLang() {
  try {
    if (localStorage.getItem(KEY) === 'hi') apply('hi');
  } catch {
    // stays English
  }
}

function apply(next: Lang) {
  lang = next;
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
