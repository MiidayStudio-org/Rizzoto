/*
 * YEH FILE KYA KARTI HAI: English aur Hindi ke beech badalne ka button.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - LangToggle: bhasha badalne ka button
 */

'use client';

import { cn } from '@/lib/cn';
import { useLang } from '@/lib/lang';

/** Shows the language it switches to, in that language. */
export function LangToggle({ className }: { className?: string }) {
  const { lang, setLang } = useLang();
  const next = lang === 'hi' ? 'en' : 'hi';
  const label = next === 'hi' ? 'हिंदी में देखें' : 'Switch to English';
  return (
    <button
      type="button"
      lang={next}
      onClick={() => setLang(next)}
      aria-label={label}
      title={label}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-lg text-[13px] font-medium text-ink-soft transition-colors hover:bg-ink/[0.05] hover:text-ink',
        className,
      )}
    >
      {next === 'hi' ? 'हिं' : 'EN'}
    </button>
  );
}
