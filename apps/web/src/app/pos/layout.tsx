/*
 * YEH FILE KYA KARTI HAI: POS ka dhaancha.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - PosLayout: login na ho to PIN wale page par bhejta hai
 */

import type { Metadata } from 'next';
import { SessionGate } from '@/components/shell/session-gate';

export const metadata: Metadata = { title: 'POS' };

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return <SessionGate signInPath="/lock">{children}</SessionGate>;
}
