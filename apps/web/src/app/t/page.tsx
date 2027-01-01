/*
 * YEH FILE KYA KARTI HAI: Table ke QR code se khulne wala page. Login nahi chahiye.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Page: GuestMenu dikhata hai
 */

import type { Metadata } from 'next';
import { GuestMenu } from './guest-menu';

export const metadata: Metadata = {
  title: 'Menu',
  description: 'See the menu and order from your table.',
  robots: { index: false },
};

/** What a table's QR code opens: /t?c=<code>. No sign-in. */
export default function Page() {
  return <GuestMenu />;
}
