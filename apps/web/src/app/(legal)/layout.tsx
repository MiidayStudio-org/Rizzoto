/*
 * YEH FILE KYA KARTI HAI: Terms, Privacy aur Support pages ka common dhaancha.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - LegalLayout: company ki jaankari bhari ho tabhi page dikhata hai, warna 404
 */

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Logo } from '@/components/logo';
import { LEGAL_PAGES, LEGAL_READY } from '@/lib/company';

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  if (!LEGAL_READY) notFound();
  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" aria-label="Home">
          <Logo />
        </Link>
        <nav className="flex gap-4 text-[13px] text-ink-soft">
          {LEGAL_PAGES.map((p) => (
            <Link key={p.href} href={p.href} className="hover:text-ink">
              {p.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mt-10 space-y-4 text-[15px] leading-relaxed text-ink-soft [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:text-ink [&_h2]:pt-4 [&_h2]:font-semibold [&_h2]:text-ink">
        {children}
      </main>
    </div>
  );
}
