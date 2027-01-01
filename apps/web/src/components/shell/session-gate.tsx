/*
 * YEH FILE KYA KARTI HAI: Login ka darwaza: login hone par hi screen dikhti hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - SessionGate: user ka data laata hai; login na ho to login page par bhejta hai
 * - check: dekhta hai ki session lock ya khatam to nahi hua
 */

'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { Button } from '@/components/ui/button';
import { isUnauthorized, SessionProvider, useLastMe, useMeQuery } from '@/lib/session';
import { sessionLocked } from '@/offline/session-lock';

/** Loads the signed-in user, or sends them to `signInPath`. */
export function SessionGate({
  children,
  signInPath = '/login',
}: {
  children: React.ReactNode;
  signInPath?: string;
}) {
  const router = useRouter();
  const { data: confirmed, error, refetch, isFetching } = useMeQuery();
  const last = useLastMe();
  const me = confirmed ?? last;
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const check = () =>
      setBlocked(sessionLocked() || (!!me && !(Date.parse(me.offlineExpiresAt) > Date.now())));
    check();
    const timer = setInterval(check, 1000);
    window.addEventListener('storage', check);
    window.addEventListener('pos-session-change', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('storage', check);
      window.removeEventListener('pos-session-change', check);
    };
  }, [me]);

  useEffect(() => {
    // ?again: the old cookie may still be here, and must not send us straight back
    if (blocked || isUnauthorized(error)) router.replace(`${signInPath}?again=1`);
  }, [blocked, error, router, signInPath]);

  if (!me || blocked || isUnauthorized(error)) {
    return (
      <div className="grid min-h-dvh place-items-center text-ink-faint">
        {error && !isUnauthorized(error) ? (
          <div role="alert" className="max-w-md space-y-4 px-6 text-center text-sm">
            <p>
              {error instanceof Error
                ? error.message
                : 'Could not load your account. Check your connection.'}
            </p>
            <Button loading={isFetching} onClick={() => refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <Spinner />
        )}
      </div>
    );
  }

  return <SessionProvider me={me}>{children}</SessionProvider>;
}
