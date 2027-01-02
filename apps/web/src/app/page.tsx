/*
 * YEH FILE KYA KARTI HAI: Website ka pehla (landing) page. Table T4 ka ek order waiter se report tak
 *   dikhata hai, phir QR order, baaki kaam aur aam sawaal.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Home: poora page dikhata hai
 * - StartLink: account banane wala button
 * - Step: order ka ek kadam, likha hua aur uski tasveer
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/logo';
import { ThemeToggle } from '@/components/theme-toggle';
import { LEGAL_PAGES, LEGAL_READY } from '@/lib/company';
import { cn } from '@/lib/cn';
import { Phone, Receipt, Shot } from './home-parts';

const TITLE = 'Rizzoto: restaurant billing, KOT and GST reports';
const DESCRIPTION =
  'Take orders, send KOTs, print GST bills and close the day from a phone, tablet or PC. In English and Hindi.';

export const metadata: Metadata = {
  metadataBase: new URL('https://rizzoto.miidaystudio.online'),
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    siteName: 'Rizzoto',
    url: '/',
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: '/shots/share.jpg', width: 1200, height: 630, alt: 'The Rizzoto POS' }],
  },
  twitter: { card: 'summary_large_image' },
};

const MORE = [
  {
    title: 'At the counter',
    body: 'Split a bill by dish or equally, join two tables, give a discount, or send the bill on WhatsApp.',
  },
  {
    title: 'Menu',
    body: 'Half and full portions, add-ons, short codes and veg marks. Bring your whole menu in from Excel.',
  },
  {
    title: 'Staff',
    body: 'Everyone gets their own login and sees only their own work. You decide who can give discounts or void a bill.',
  },
  {
    title: 'Cash drawer',
    body: 'Count the cash first, then see what the drawer should have had. Any difference goes in the day summary.',
  },
  {
    title: 'Stock',
    body: 'Add recipes, and ingredients go down as dishes sell. Record purchases and wastage in the same place.',
  },
  {
    title: 'Hotel rooms',
    body: 'If you also run rooms, turn on bookings, check-in and housekeeping, and charge meals to the room.',
  },
];

const QUESTIONS = [
  {
    q: 'What do I need to start?',
    a: 'A phone, tablet or computer with a browser. Add a bill printer when you want paper bills and KOTs.',
  },
  {
    q: 'What happens when the internet goes?',
    a: 'A counter you have set up as a POS device keeps taking orders and printing bills, and sends everything up when the connection is back. To keep tablets and the kitchen screen working together without internet, run the Rizzoto app on a Windows PC at the counter.',
  },
  {
    q: 'How do my customers pay?',
    a: 'The way they do now: your own UPI QR, your card machine or cash. The money never passes through Rizzoto. You only mark how each bill was paid.',
  },
  {
    q: 'Does it take care of GST?',
    a: 'Bills show CGST and SGST with invoice numbers in order, and you can download the month as a file for your CA. Rizzoto does not file the return for you.',
  },
  {
    q: 'Can my staff use it in Hindi?',
    a: 'Yes. The billing and kitchen screens and the guest menu switch between English and Hindi with one button. Bills and KOTs print in English.',
  },
];

function StartLink({ children }: { children: React.ReactNode }) {
  return (
    <Link
      href="/login"
      className="inline-block rounded-xl bg-ink px-6 py-3.5 text-[15px] font-medium text-on-ink transition-colors hover:bg-ink/85"
    >
      {children}
    </Link>
  );
}

function Step({
  title,
  body,
  flip,
  children,
}: {
  title: string;
  body: string;
  /** picture on the left */
  flip?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className="grid items-center gap-8 lg:grid-cols-12 lg:gap-14">
      <div className={cn('lg:col-span-4', flip && 'lg:order-2')}>
        <h3 className="text-2xl font-semibold tracking-tight text-balance">{title}</h3>
        <p className="mt-3 max-w-md text-base leading-relaxed text-ink-soft">{body}</p>
      </div>
      <div className="lg:col-span-8">{children}</div>
    </li>
  );
}

const FRAME = 'overflow-hidden rounded-xl border border-line-strong sm:rounded-2xl';

export default function Home() {
  return (
    <>
      <header className="sticky top-0 z-30 bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-6">
          <Logo />
          <nav className="flex items-center gap-1 text-sm">
            {[
              ['#order', 'How it works'],
              ['#more', 'Features'],
              ['#questions', 'Questions'],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="hidden rounded-lg px-3 py-2 text-ink-soft hover:text-ink md:block"
              >
                {label}
              </a>
            ))}
            <ThemeToggle />
            <Link
              href="/login"
              className="ml-2 rounded-[10px] border border-line-strong px-4 py-2 font-medium transition-colors hover:bg-card"
            >
              Sign in
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-10 sm:px-6 lg:pt-20 lg:pb-16">
          <div className="grid items-end gap-8 lg:grid-cols-[1.5fr_1fr] lg:gap-16">
            <h1 className="text-[42px] leading-[1.04] font-semibold tracking-[-0.035em] text-balance sm:text-6xl lg:text-7xl">
              One order, from the table to the tax report.
            </h1>
            <div>
              <p className="max-w-md text-[17px] leading-relaxed text-ink-soft">
                Rizzoto is billing software for restaurants and cafes. Take the order on a phone,
                cook from the kitchen screen, and print the GST bill at the counter.
              </p>
              <div className="mt-6">
                <StartLink>Create your account</StartLink>
              </div>
            </div>
          </div>

          <div className="relative mt-12 lg:mt-16 lg:pb-16">
            {/* the whole screen is too small to read on a phone: show only the order */}
            <div className={cn(FRAME, 'mx-auto max-w-[340px] sm:hidden')}>
              <Shot
                name="ticket"
                size={[592, 1060]}
                alt="Table T4’s order: four dishes, GST and a total of ₹1,187"
              />
            </div>
            <div className={cn(FRAME, 'hidden sm:block lg:ml-28')}>
              <Shot
                name="order"
                alt="The billing screen: the menu on the left, and Table T4’s order with a total of ₹1,187 on the right"
              />
            </div>
            <Receipt className="absolute bottom-0 left-0 hidden w-[290px] lg:block" />
          </div>
        </section>

        <section id="order" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:py-28">
            <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              Follow Table T4’s dinner
            </h2>
            <ol className="mt-14 space-y-20 lg:mt-20 lg:space-y-28">
              <Step
                title="The waiter takes the order at the table"
                body="Any phone will do. Tap the dishes, choose half or full, add a note like “less oil”. Here the screen is in Hindi."
              >
                <Phone name="hindi" alt="The order screen on a phone, in Hindi" />
              </Step>
              <Step
                flip
                title="The kitchen sees it straight away"
                body="Each station gets its own ticket: naan to the tandoor, dal to the curry section, lassi to the bar. Every ticket shows how long it has been waiting."
              >
                <div className={FRAME}>
                  <Shot
                    name="kitchen"
                    className="max-w-none max-sm:w-[230%]"
                    alt="The kitchen screen with a ticket for each station and the minutes it has waited"
                  />
                </div>
              </Step>
              <Step
                title="The cashier prints the bill"
                body="GST is already worked out. Take the money in cash, on your card machine or on your own UPI QR, and mark how it was paid."
              >
                <div className="rounded-2xl bg-ink/[0.05] px-5 py-12">
                  <Receipt className="mx-auto w-full max-w-[290px]" />
                </div>
              </Step>
              <Step
                flip
                title="You see the day’s numbers"
                body="Sales by day, dish and payment type, from wherever you are. The day summary points out voids, discounts and bills that were printed again."
              >
                <div className={FRAME}>
                  <Shot
                    name="reports"
                    className="max-w-none max-sm:-ml-[43%] max-sm:w-[230%]"
                    alt="The sales report for seven days, with net sales, number of orders, average bill and GST collected"
                  />
                </div>
              </Step>
            </ol>
          </div>
        </section>

        <section className="border-y border-line bg-card">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 sm:px-6 lg:grid-cols-2 lg:py-28">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
                Or let guests order from their own phone
              </h2>
              <p className="mt-5 max-w-lg text-[17px] leading-relaxed text-ink-soft">
                Print a QR code for each table. Guests scan it, see your menu and send their order.
                Your staff get an alert, and nothing goes to the kitchen until they accept it.
              </p>
              <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-ink-soft">
                Guests can also call the waiter or ask for the bill. They don’t need an app or an
                account.
              </p>
            </div>
            <Phone
              name="guest"
              alt="The menu a guest sees after scanning the QR code on Table T5"
            />
          </div>
        </section>

        <section id="more" className="scroll-mt-16">
          <div className="mx-auto max-w-6xl px-5 py-20 sm:px-6 lg:py-28">
            <h2 className="max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              The rest of the work is here too
            </h2>
            <dl className="mt-12 grid gap-x-14 md:grid-cols-2">
              {MORE.map((item) => (
                <div
                  key={item.title}
                  className="grid gap-1 border-t border-line py-6 sm:grid-cols-[130px_1fr] sm:gap-6"
                >
                  <dt className="font-semibold">{item.title}</dt>
                  <dd className="leading-relaxed text-ink-soft">{item.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="questions" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:px-6 lg:grid-cols-[1fr_1.6fr] lg:py-28">
            <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
              Questions owners ask
            </h2>
            <div className="divide-y divide-line border-y border-line">
              {QUESTIONS.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span
                      aria-hidden
                      className="text-xl text-ink-faint transition-transform group-open:rotate-45"
                    >
                      +
                    </span>
                  </summary>
                  <p className="max-w-xl pb-6 leading-relaxed text-ink-soft">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-line bg-card">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-5 py-20 sm:px-6 lg:flex-row lg:items-center">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
                Try it with your own menu
              </h2>
              <p className="mt-4 text-[17px] text-ink-soft">
                Sign up with your email, add a few dishes and make a bill.
              </p>
            </div>
            <StartLink>Create your account</StartLink>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-ink-faint sm:px-6">
          <Logo />
          {LEGAL_READY && (
            <nav className="flex gap-4">
              {LEGAL_PAGES.map((p) => (
                <Link key={p.href} href={p.href} className="hover:text-ink">
                  {p.label}
                </Link>
              ))}
            </nav>
          )}
          <p>Made in India</p>
        </div>
      </footer>
    </>
  );
}
