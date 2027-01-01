/*
 * YEH FILE KYA KARTI HAI: Business ke paas hotel hai ya nahi, yeh check.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - useHasHotel: hotel ho tabhi true deta hai, taaki baaki ko hotel ki screen na dikhe
 */

'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { HotelProperty } from './types';

/** True once this business really runs a hotel, so everyone else never sees hotel screens. */
export function useHasHotel() {
  const { me, can } = useSession();
  const allowed = can('hotel.view') || can('hotel.housekeeping') || can('hotel.manage');
  const { data } = useQuery({
    queryKey: ['hotel-properties', me.business.id],
    queryFn: () => api<HotelProperty[]>('/pms/properties'),
    enabled: allowed,
    staleTime: 5 * 60_000,
  });
  return allowed && Boolean(data?.length);
}
