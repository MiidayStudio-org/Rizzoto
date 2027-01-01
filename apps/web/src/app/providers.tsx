/*
 * YEH FILE KYA KARTI HAI: Poori app ke common hisse: data laane wala client, theme ke hisaab se
 *   messages waghera.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - retry: request dobara karni hai ya nahi tay karta hai
 * - Providers: in common hisson ko saari screens par lagata hai
 * - retry: internet aane par adhura logout poora karta hai
 */

'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { domMax, LazyMotion, MotionConfig } from 'motion/react';
import { Fragment, useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import { ApiError } from '@/lib/api';
import { loadLang, useLang } from '@/lib/lang';
import { useTheme } from '@/lib/theme';
import { retryLogout } from '@/offline/logout';

// no point retrying when offline (the till falls back to its own data) or
// when the server said no
const retry = (count: number, err: unknown) =>
  count < 1 && !(err instanceof ApiError && (err.status === 0 || err.status < 500));

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // 'always': queries must still run offline, they read the till's local copy
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry, networkMode: 'always' },
          mutations: { networkMode: 'always' },
        },
      }),
  );

  const { theme } = useTheme();
  const { lang } = useLang();
  useEffect(loadLang, []);

  useEffect(() => {
    const retry = () => {
      void retryLogout();
    };
    retry();
    const timer = setInterval(retry, 5000);
    window.addEventListener('online', retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', retry);
    };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  return (
    <QueryClientProvider client={client}>
      <LazyMotion features={domMax} strict>
        <MotionConfig reducedMotion="user">
          {/* a new language draws every screen again */}
          <Fragment key={lang}>{children}</Fragment>
        </MotionConfig>
      </LazyMotion>
      <Toaster
        theme={theme}
        position="bottom-center"
        toastOptions={{
          className: '!rounded-xl !border-line !text-[13px] !shadow-lg !shadow-black/5',
        }}
      />
    </QueryClientProvider>
  );
}
