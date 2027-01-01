/*
 * YEH FILE KYA KARTI HAI: POS ki upar wali patti: outlet ka naam, user aur logout.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - PosHeader: upar ki patti dikhata hai
 * - close: bahar click karne par menu band karta hai
 * - signOut: session band karke PIN ya login screen par bhejta hai
 */

'use client';

import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { ArrowLeft, ChefHat, Lock, LogOut } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { APP_NAME, LogoMark } from '@/components/logo';
import { LangToggle } from '@/components/lang-toggle';
import { ThemeToggle } from '@/components/theme-toggle';
import { api } from '@/lib/api';
import { t } from '@/lib/lang';
import { useSession } from '@/lib/session';
import { forgetSession } from '@/offline/cache';
import { allSaved, forgetDrafts, isSaving } from './lane';
import { SyncStatus } from './sync-status';

export function PosHeader({ onHome }: { onHome: () => void }) {
  const { me, outletId, can } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const outlet = me.outlets.find((o) => o.id === outletId);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  // ending the session sends shared tills back to the PIN screen
  async function signOut(to: '/lock' | '/login') {
    setOpen(false);
    // the server refuses anything that arrives after the session ends
    if (isSaving()) {
      const waiting = toast.loading(t('Saving the last changes…'));
      await allSaved();
      toast.dismiss(waiting);
    }
    forgetDrafts();
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    await forgetSession();
    queryClient.clear();
    router.replace(to);
  }

  return (
    <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line bg-paper px-3 sm:px-4">
      <Link
        href="/dashboard"
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-[13px] font-medium transition-colors hover:border-line-strong"
      >
        <ArrowLeft className="size-4" /> {t('Dashboard')}
      </Link>
      <button
        onClick={onHome}
        className="flex min-w-0 items-center gap-2"
        aria-label={t('Back to tables')}
      >
        <LogoMark className="hidden shrink-0 sm:block" />
        <span className="hidden truncate text-[15px] font-semibold tracking-tight sm:block">
          {outlet?.name ?? APP_NAME}
        </span>
      </button>

      <div className="ml-auto flex items-center gap-1">
        <SyncStatus />
        {can('kitchen.view') && (
          <Link
            href="/kitchen"
            className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-[13px] text-ink-soft hover:bg-ink/[0.04] hover:text-ink"
          >
            <ChefHat className="size-4" /> <span className="hidden sm:inline">{t('Kitchen')}</span>
          </Link>
        )}

        <LangToggle />
        <ThemeToggle />

        <div ref={ref} className="relative">
          <button
            onClick={() => setOpen(!open)}
            className="flex h-9 items-center gap-2 rounded-lg pr-1 pl-2 hover:bg-ink/[0.04]"
          >
            <span className="hidden text-right sm:block">
              <span className="block text-[13px] leading-tight font-medium">{me.user.name}</span>
              <span className="block text-[11px] leading-tight text-ink-faint">
                {me.user.role.name}
              </span>
            </span>
            <span className="grid size-7 place-items-center rounded-full bg-ink text-xs font-medium text-on-ink">
              {me.user.name.slice(0, 1).toUpperCase()}
            </span>
          </button>
          <AnimatePresence>
            {open && (
              <m.div
                className="absolute top-full right-0 z-30 mt-1.5 w-52 rounded-xl border border-line bg-card p-1 shadow-lg shadow-black/[0.06]"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
              >
                <button
                  onClick={() => signOut('/lock')}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-paper"
                >
                  <Lock className="size-4 text-ink-faint" /> {t('Lock / switch user')}
                </button>
                <button
                  onClick={() => signOut('/login')}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-paper"
                >
                  <LogOut className="size-4 text-ink-faint" /> {t('Sign out')}
                </button>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
