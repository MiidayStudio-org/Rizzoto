/*
 * YEH FILE KYA KARTI HAI: Page na mile to dikhne wali screen.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - NotFound: "page nahi mila" dikhata hai
 */

import Link from 'next/link';
import { Logo } from '@/components/logo';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <Logo />
        <h1 className="mt-8 text-2xl font-semibold tracking-tight">This page doesn’t exist</h1>
        <p className="mt-2 text-sm text-ink-soft">The link may be old or mistyped.</p>
        <Link
          href="/dashboard"
          className="mt-6 inline-flex h-10 items-center rounded-[10px] bg-ink px-4 text-sm font-medium text-on-ink hover:bg-ink/85"
        >
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
