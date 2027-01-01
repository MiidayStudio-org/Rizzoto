/*
 * YEH FILE KYA KARTI HAI: WhatsApp par bheje bill ke link se khulne wala page. Login nahi chahiye.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Page: GuestBill dikhata hai
 */

import type { Metadata } from 'next';
import { GuestBill } from './guest-bill';

export const metadata: Metadata = {
  title: 'Your bill',
  description: 'Your bill from the restaurant.',
  robots: { index: false },
};

/** What a shared bill link opens: /bill?c=<code>. No sign-in. */
export default function Page() {
  return <GuestBill />;
}
