/*
 * YEH FILE KYA KARTI HAI: Guest ke phone par uska bill dikhata hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - load: link ke code se bill mangwata hai
 * - GuestBill: bill ka poora page
 * - Line: naam aur amount ki ek line
 */

'use client';

import { formatMoney, ORDER_TYPES, type SharedBill } from '@pos/shared';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

class BillError extends Error {
  constructor(public status: number) {
    super('bill');
  }
}

// not lib/api: that one belongs to the staff app and its session
async function load(code: string): Promise<SharedBill> {
  const res = await fetch(`/api/bill-links/${encodeURIComponent(code)}`, {
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!res?.ok) throw new BillError(res?.status ?? 0);
  return res.json();
}

export function GuestBill() {
  const [code, setCode] = useState<string | null>();
  useEffect(() => setCode(new URLSearchParams(window.location.search).get('c')), []);
  const {
    data: bill,
    error,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['shared-bill', code],
    queryFn: () => load(code!),
    enabled: Boolean(code),
    staleTime: Infinity,
  });

  const gone = code === null || (error instanceof BillError && error.status === 404);
  if (gone || error)
    return (
      <main className="grid min-h-dvh content-center justify-items-center gap-4 px-8 text-center">
        <p className="text-lg font-semibold">
          {gone ? 'This bill link no longer works' : 'Could not open the bill'}
        </p>
        <p className="text-sm text-ink-soft">
          {gone ? 'Ask the restaurant to send it again.' : 'Check your internet and try again.'}
        </p>
        {!gone && (
          <Button loading={isFetching} onClick={() => refetch()}>
            Try again
          </Button>
        )}
      </main>
    );
  if (!bill)
    return (
      <main className="grid min-h-dvh place-items-center text-ink-faint">
        <Spinner />
      </main>
    );

  const { outlet } = bill;
  return (
    <main className="mx-auto max-w-md px-4 py-6 sm:py-10 print:max-w-none print:p-0">
      <article className="rounded-2xl border border-line bg-card p-6 print:border-0">
        <header className="text-center">
          <h1 className="text-xl font-semibold tracking-tight">{bill.business}</h1>
          <p className="mt-1 text-[13px] text-ink-soft">
            {[outlet.name !== bill.business && outlet.name, outlet.addressLine, outlet.city]
              .filter(Boolean)
              .join(', ')}
          </p>
          <p className="text-xs text-ink-faint">
            {[
              outlet.phone && `Ph ${outlet.phone}`,
              outlet.gstin && `GSTIN ${outlet.gstin}`,
              outlet.fssaiNo && `FSSAI ${outlet.fssaiNo}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>

        <div className="mt-5 flex justify-between gap-4 border-y border-line py-3 text-[13px]">
          <div>
            <p className="font-medium">{outlet.gstin ? 'Tax invoice' : 'Bill'}</p>
            <p className="font-mono text-xs text-ink-soft">{bill.invoiceNo}</p>
            {bill.customerGstin && (
              <p className="text-xs text-ink-soft">Your GSTIN {bill.customerGstin}</p>
            )}
          </div>
          <div className="text-right text-xs text-ink-soft">
            <p>
              {new Date(bill.issuedAt).toLocaleString('en-IN', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </p>
            <p>
              {bill.table ? `Table ${bill.table}` : ORDER_TYPES[bill.type]} · #{bill.orderNo}
            </p>
          </div>
        </div>

        <ul className="space-y-2 py-4 text-sm">
          {bill.lines.map((line, i) => (
            <li key={i} className="flex justify-between gap-4">
              <span>
                {line.quantity} × {line.name}
                {line.variantName && ` (${line.variantName})`}
                {line.addOns.length > 0 && (
                  <span className="block text-xs text-ink-faint">{line.addOns.join(', ')}</span>
                )}
              </span>
              <span className="tabular">{formatMoney(line.total)}</span>
            </li>
          ))}
        </ul>

        <div className="space-y-1.5 border-t border-line pt-4 text-[13px] text-ink-soft">
          <Line label="Subtotal" value={bill.subtotal} />
          {bill.discount > 0 && <Line label="Discount" value={-bill.discount} />}
          {bill.serviceCharge > 0 && <Line label="Service charge" value={bill.serviceCharge} />}
          {bill.taxes.map((t) => (
            <Line key={`${t.name}-${t.rate}`} label={`${t.name} ${t.rate}%`} value={t.amount} />
          ))}
          {bill.roundOff !== 0 && <Line label="Round off" value={bill.roundOff} />}
        </div>
        <div className="mt-3 flex items-baseline justify-between border-t border-line pt-3">
          <span className="font-medium">{bill.paid ? 'Paid' : 'Total'}</span>
          <span className="tabular text-2xl font-semibold tracking-tight">
            {formatMoney(bill.total)}
          </span>
        </div>
        {bill.footer && <p className="mt-5 text-center text-xs text-ink-faint">{bill.footer}</p>}
      </article>
      <div className="mt-4 text-center print:hidden">
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" /> Save or print
        </Button>
      </div>
    </main>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <p className="tabular flex justify-between gap-4">
      <span>{label}</span>
      <span>{formatMoney(value)}</span>
    </p>
  );
}
