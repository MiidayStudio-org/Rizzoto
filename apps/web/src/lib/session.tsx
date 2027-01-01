/*
 * YEH FILE KYA KARTI HAI: Login user, uska outlet aur permissions saari screens tak pahunchata hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - useMeQuery: server se login user ki jaankari laata hai
 * - useLastMe: pichhli baar ka user deta hai, taaki screen jaldi khule
 * - SessionProvider: user aur outlet ko saari screens tak pahunchata hai
 * - setOutletId: outlet badalta hai aur yaad rakhta hai
 * - can: user ke paas permission hai ya nahi
 * - useSession: kisi bhi screen mein user ka data deta hai
 * - isUnauthorized: error login na hone ka hai ya nahi
 */

'use client';

import type { Permission } from '@pos/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { cachedApi, readCache } from '@/offline/cache';
import { ApiError } from './api';
import type { Me } from './types';

const OUTLET_KEY = 'pos.outlet';

type Session = {
  me: Me;
  outletId: string;
  setOutletId: (id: string) => void;
  can: (permission: Permission) => boolean;
};

const SessionContext = createContext<Session | null>(null);

export function useMeQuery() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => cachedApi<Me>('me', '/auth/me'),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * Who was signed in on this device last time, so the screen can open while the
 * server confirms it. Only the frame depends on this: every request is still
 * checked, and signing out clears it.
 */
export function useLastMe() {
  const { data } = useQuery({
    queryKey: ['me-last'],
    queryFn: async () => (await readCache<Me>('me')) ?? null,
    staleTime: Infinity,
    gcTime: 0,
  });
  // too old to trust: wait for the server instead
  return data && Date.parse(data.offlineExpiresAt) > Date.now() ? data : undefined;
}

export function SessionProvider({ me, children }: { me: Me; children: React.ReactNode }) {
  const [outletId, setOutletIdState] = useState(me.outlets[0]?.id ?? '');

  // restore the last outlet the user picked on this device
  useEffect(() => {
    try {
      const saved = localStorage.getItem(OUTLET_KEY);
      if (saved && me.outlets.some((o) => o.id === saved)) setOutletIdState(saved);
    } catch {}
  }, [me.outlets]);

  const setOutletId = (id: string) => {
    setOutletIdState(id);
    try {
      localStorage.setItem(OUTLET_KEY, id);
    } catch {}
  };

  const can = (permission: Permission) => me.user.isOwner || me.permissions.includes(permission);

  return (
    <SessionContext.Provider value={{ me, outletId, setOutletId, can }}>
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside the dashboard');
  return ctx;
}

export const isUnauthorized = (err: unknown) => err instanceof ApiError && err.status === 401;
