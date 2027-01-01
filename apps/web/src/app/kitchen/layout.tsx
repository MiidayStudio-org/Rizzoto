/*
 * YEH FILE KYA KARTI HAI: Kitchen screen ka dhaancha.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - KitchenLayout: login na ho to PIN wale page par bhejta hai
 */

import type { Metadata } from 'next';
import { SessionGate } from '@/components/shell/session-gate';

export const metadata: Metadata = { title: 'Kitchen' };

export default function KitchenLayout({ children }: { children: React.ReactNode }) {
  return <SessionGate signInPath="/lock">{children}</SessionGate>;
}
