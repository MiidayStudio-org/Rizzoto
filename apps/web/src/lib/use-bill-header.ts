/*
 * YEH FILE KYA KARTI HAI: Bill ke upar chhapne wali details.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - useBillHeader: business aur outlet ka naam, pata waghera deta hai
 */

'use client';

import { useQuery } from '@tanstack/react-query';
import { cachedApi } from '@/offline/cache';
import { useEffect } from 'react';
import { setPaper } from './print';
import { useSession } from './session';
import type { Business, Outlet } from './types';

/** Business + outlet details printed on the bill header. */
export function useBillHeader() {
  const { outletId, me } = useSession();
  const outlets = useQuery({
    queryKey: ['outlets'],
    queryFn: () => cachedApi<Outlet[]>('outlets', '/outlets'),
    staleTime: 10 * 60_000,
  });
  const business = useQuery({
    queryKey: ['business'],
    queryFn: () => cachedApi<Business>('business', '/business'),
    staleTime: 10 * 60_000,
  });
  const outlet = outlets.data?.find((o) => o.id === outletId);
  useEffect(() => {
    if (outlet) setPaper(outlet.settings);
  }, [outlet]);
  return {
    businessName: business.data?.name ?? me.business.name,
    outlet: outlet ?? { name: me.outlets.find((o) => o.id === outletId)?.name ?? '' },
  };
}
