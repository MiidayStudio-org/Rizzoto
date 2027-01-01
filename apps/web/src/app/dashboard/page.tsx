/*
 * YEH FILE KYA KARTI HAI: Dashboard ka pehla page: aaj ki sale, chal rahe orders aur setup ki madad.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - HomePage: pehla page banata hai
 * - GettingStarted: naye business ko batata hai ki setup mein kya baaki hai
 * - Sales: pichhle 7 din ki sale dikhata hai
 * - show: data aane tak number ki jagah "—" dikhata hai
 * - RunningOrders: abhi chal rahe orders dikhata hai
 * - StaffCode: staff login ka business code dikhata hai
 * - copy: business code ko clipboard mein copy karta hai
 * - greeting: samay ke hisaab se Good morning/afternoon/evening deta hai
 * - lastDays: pichhle kuch dinon ki tareekhein deta hai
 * - weekday: tareekh se din ka naam deta hai, jaise Mon
 */

'use client';

import { addDays, formatMoney, ORDER_TYPES } from '@pos/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, Copy, MonitorSmartphone } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Bars } from '@/components/bars';
import { businessToday } from '@/components/date-range';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Order } from '@/lib/pos-types';
import { useSession } from '@/lib/session';
import type { DiningTable, MenuItem, Staff } from '@/lib/types';

export default function HomePage() {
  const { me, can } = useSession();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[22px] font-semibold tracking-tight">
          {greeting()}, {me.user.name.split(' ')[0]}
        </h1>
        {/* bigger screens have this button in the sidebar */}
        {can('order.take') && (
          <Link
            href="/pos"
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[15px] font-medium text-on-ink lg:hidden"
          >
            <MonitorSmartphone className="size-4" /> Open POS
          </Link>
        )}
      </div>

      <GettingStarted />
      {can('reports.view') && <Sales />}
      {can('order.take') && <RunningOrders />}
      {can('staff.manage') && <StaffCode />}
    </div>
  );
}

/** Only while something is still missing; it can also be put away for good. */
function GettingStarted() {
  const { me, outletId, can } = useSession();
  const key = `dashboard.setup-hidden.${me.business.id}`;
  const [hidden, setHidden] = useState(() => localStorage.getItem(key) === '1');

  const items = useQuery({
    queryKey: ['menu-items'],
    queryFn: () => api<MenuItem[]>('/menu/items'),
    enabled: !hidden && can('menu.manage'),
  });
  const floor = useQuery({
    queryKey: ['floor', outletId],
    queryFn: () => api<{ tables: DiningTable[] }>(`/outlets/${outletId}/floor`),
    enabled: !hidden && Boolean(outletId) && can('tables.manage'),
  });
  const staff = useQuery({
    queryKey: ['staff'],
    queryFn: () => api<Staff[]>('/staff'),
    enabled: !hidden && can('staff.manage'),
  });

  const steps = [
    {
      show: can('menu.manage'),
      loaded: items.isSuccess,
      done: Boolean(items.data?.length),
      title: 'Add your dishes',
      body: 'Names and prices are enough to start billing.',
      href: '/dashboard/menu',
    },
    {
      show: can('tables.manage'),
      loaded: floor.isSuccess,
      done: Boolean(floor.data?.tables.length),
      title: 'Set up tables',
      body: 'Not needed if you only do takeaway.',
      href: '/dashboard/tables',
    },
    {
      show: can('staff.manage'),
      loaded: staff.isSuccess,
      done: (staff.data?.length ?? 0) > 1,
      title: 'Add your staff',
      body: 'Waiters and cashiers get their own login.',
      href: '/dashboard/staff',
    },
  ].filter((step) => step.show);
  const next = steps.find((step) => !step.done);

  if (hidden || !next || !steps.every((step) => step.loaded)) return null;

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="flex items-center justify-between px-5 pt-4 pb-3">
        <h2 className="text-sm font-semibold">Getting started</h2>
        <button
          onClick={() => {
            localStorage.setItem(key, '1');
            setHidden(true);
          }}
          className="-mr-2 rounded-lg px-2 py-1 text-[13px] text-ink-faint hover:text-ink"
        >
          Hide
        </button>
      </div>
      <ol className="divide-y divide-line border-t border-line">
        {steps.map((step, i) => (
          <li key={step.title}>
            <Link
              href={step.href}
              className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-paper/60"
            >
              <span
                className={cn(
                  'tabular grid size-6 shrink-0 place-items-center rounded-full border text-xs',
                  step.done ? 'border-ink bg-ink text-on-ink' : 'border-line-strong text-ink-soft',
                )}
              >
                {step.done ? <Check className="size-3.5" strokeWidth={2.5} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block text-sm', step.done && 'text-ink-faint')}>
                  {step.title}
                </span>
                {!step.done && (
                  <span className="block text-[13px] text-ink-faint">{step.body}</span>
                )}
              </span>
              {step === next && <ArrowRight className="size-4 shrink-0 text-ink-soft" />}
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Sales() {
  const { outletId } = useSession();
  const days = lastDays(7);
  const [from, today] = [days[0], days[6]];
  const { data } = useQuery({
    queryKey: ['report-sales', 'week', outletId, today],
    queryFn: () =>
      api<{ byDay: { date: string; orders: number; total: number }[] }>(
        `/reports/sales?from=${from}&to=${today}&outletId=${outletId}`,
      ),
    enabled: Boolean(outletId),
    refetchInterval: 60_000,
  });

  const week = days.map((date) => {
    const day = data?.byDay.find((d) => d.date === date);
    return { date, orders: Number(day?.orders ?? 0), total: Number(day?.total ?? 0) };
  });
  const now = week[6];
  const yesterday = week[5];
  const show = (value: string) => (data ? value : '—');

  return (
    <section className="rounded-2xl border border-line bg-card">
      <div className="grid gap-6 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] md:gap-10">
        <div>
          <h2 className="text-[13px] text-ink-soft">Today’s sales</h2>
          <p className="tabular mt-1 text-4xl font-semibold tracking-tight">
            {show(formatMoney(now.total))}
          </p>
          <p className="tabular mt-1 text-[13px] text-ink-faint">
            Yesterday {show(formatMoney(yesterday.total))}
          </p>
          <dl className="mt-6 flex gap-10">
            <div>
              <dt className="text-[13px] text-ink-soft">Bills</dt>
              <dd className="tabular mt-0.5 text-lg font-semibold">{show(String(now.orders))}</dd>
            </div>
            <div>
              <dt className="text-[13px] text-ink-soft">Average bill</dt>
              <dd className="tabular mt-0.5 text-lg font-semibold">
                {show(formatMoney(now.orders ? Math.round(now.total / now.orders) : 0))}
              </dd>
            </div>
          </dl>
        </div>

        <div className="min-w-0">
          <div className="flex items-center justify-between">
            <h2 className="text-[13px] text-ink-soft">Last 7 days</h2>
            <Link
              href="/dashboard/reports"
              className="inline-flex items-center gap-1 text-[13px] font-medium hover:underline"
            >
              See reports <ArrowRight className="size-3.5" />
            </Link>
          </div>
          <Bars
            height={96}
            data={week.map((day) => ({
              key: day.date,
              label: day.date === today ? 'Today' : weekday(day.date),
              value: day.total,
              hint: `${day.orders} ${day.orders === 1 ? 'bill' : 'bills'}`,
            }))}
          />
        </div>
      </div>
    </section>
  );
}

function RunningOrders() {
  const { outletId } = useSession();
  const { data } = useQuery({
    queryKey: ['running-orders', outletId],
    queryFn: () => api<Order[]>(`/orders/active?outletId=${outletId}`),
    enabled: Boolean(outletId),
    refetchInterval: 60_000,
  });
  if (!data) return null;

  const total = data.reduce((sum, o) => sum + Number(o.grandTotal) - Number(o.paidTotal), 0);

  return (
    <section className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="flex items-center justify-between gap-4 px-5 py-4">
        <h2 className="text-sm font-semibold">Running orders</h2>
        {data.length > 0 && (
          <span className="tabular text-[13px] text-ink-soft">
            {data.length} open · {formatMoney(total)} to collect
          </span>
        )}
      </div>
      {data.length === 0 ? (
        <p className="border-t border-line px-5 py-6 text-[13px] text-ink-faint">
          No open orders right now.
        </p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {data.slice(0, 5).map((order) => (
            <li key={order.id} className="flex items-center gap-4 px-5 py-3 text-sm">
              <span className="min-w-0 flex-1 truncate">
                {order.table ? `Table ${order.table.name}` : ORDER_TYPES[order.type]}
                <span className="text-ink-faint"> · #{order.orderNo}</span>
              </span>
              {order.status === 'BILLED' && (
                <span className="rounded bg-ink px-1.5 py-0.5 text-[11px] font-medium text-on-ink">
                  Bill printed
                </span>
              )}
              <span className="tabular font-medium">{formatMoney(order.grandTotal)}</span>
            </li>
          ))}
        </ul>
      )}
      {data.length > 0 && (
        <Link
          href="/pos"
          className="flex items-center justify-center gap-1 border-t border-line px-5 py-3 text-[13px] font-medium transition-colors hover:bg-paper/60"
        >
          {data.length > 5 ? `See all ${data.length} in POS` : 'Open in POS'}
          <ArrowRight className="size-3.5" />
        </Link>
      )}
    </section>
  );
}

function StaffCode() {
  const { me } = useSession();
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(me.business.businessCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[13px] text-ink-soft">
      Business code for staff sign-in:
      <button
        onClick={copy}
        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 font-mono text-sm font-medium tracking-wide text-ink hover:bg-ink/[0.05]"
        aria-label="Copy business code"
      >
        {me.business.businessCode}
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5 text-ink-faint" />}
      </button>
    </p>
  );
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Dates like "2026-10-08", oldest first, ending today. */
function lastDays(count: number) {
  const today = businessToday();
  return Array.from({ length: count }, (_, i) => addDays(today, i - count + 1));
}

const weekday = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'short' });
