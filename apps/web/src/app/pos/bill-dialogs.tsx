/*
 * YEH FILE KYA KARTI HAI: Bill ke kam istemaal hone wale popups: bill baantna, table jodna aur bill
 *   WhatsApp par bhejna.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - SplitDialog: bill ko barabar ya dish ke hisaab se baantne ka popup
 * - move: alag bill mein jaane wali quantity badalta hai
 * - JoinDialog: doosri table ka order is order mein jodne ka popup
 * - useBillLink: bill ka link laata hai, aur yeh ki yahan se seedha bhej sakte hain ya nahi
 * - SendBillDialog: bill ka link WhatsApp par bhejne ka popup
 * - SendBill: number aur Send button; outlet mein chalu ho to seedha Send, warna WhatsApp kholkar.
 *     Payment ke popup mein bhi yahi lagta hai
 * - copy: link copy karta hai
 * - SendStatus: message gaya, ja raha hai, ya kyun nahi gaya, yeh dikhata hai
 */

'use client';

import { type BillMessage, formatMoney, ORDER_TYPES } from '@pos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, MessageCircle, Minus, Plus, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Sheet } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { Tabs } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { t } from '@/lib/lang';
import type { Order, OrderItem } from '@/lib/pos-types';

export type SplitLine = Pick<OrderItem, 'id' | 'itemName' | 'variantName'> & { quantity: number };

export function SplitDialog({
  lines,
  due,
  open,
  busy,
  byDish,
  onClose,
  onEqual,
  onSplit,
}: {
  lines: SplitLine[];
  due: number;
  open: boolean;
  busy: boolean;
  /** false once the bill is printed: then only the payment can be shared */
  byDish: boolean;
  onClose: () => void;
  onEqual: (people: number) => void;
  onSplit: (items: { itemId: string; quantity: number }[]) => void;
}) {
  const [how, setHow] = useState<'equal' | 'dish'>('equal');
  const [people, setPeople] = useState(2);
  const [moving, setMoving] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!open) return;
    setHow('equal');
    setPeople(2);
    setMoving({});
  }, [open]);

  const move = (line: SplitLine, by: number) =>
    setMoving((m) => ({
      ...m,
      [line.id]: Math.min(Math.max((m[line.id] ?? 0) + by, 0), line.quantity),
    }));
  const items = lines
    .filter((l) => moving[l.id])
    .map((l) => ({ itemId: l.id, quantity: moving[l.id] }));
  const nothingLeft = lines.every((l) => moving[l.id] === l.quantity);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Split bill')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          {how === 'equal' ? (
            <Button onClick={() => onEqual(people)}>
              {t('Take')} {people} {t('payments')}
            </Button>
          ) : (
            <Button
              loading={busy}
              disabled={!items.length || nothingLeft}
              onClick={() => onSplit(items)}
            >
              {t('Make new bill')}
            </Button>
          )}
        </>
      }
    >
      {byDish && (
        <Tabs
          className="mb-5"
          value={how}
          onChange={setHow}
          options={[
            { value: 'equal', label: t('Equally') },
            { value: 'dish', label: t('By dish') },
          ]}
        />
      )}
      {how === 'equal' ? (
        <div className="text-center">
          <div className="flex items-center justify-center gap-4">
            <Button
              variant="secondary"
              aria-label={t('Fewer people')}
              disabled={people <= 2}
              onClick={() => setPeople(people - 1)}
            >
              <Minus className="size-4" />
            </Button>
            <span className="tabular w-28 text-lg font-semibold">
              {people} {t('people')}
            </span>
            <Button
              variant="secondary"
              aria-label={t('More people')}
              disabled={people >= 10}
              onClick={() => setPeople(people + 1)}
            >
              <Plus className="size-4" />
            </Button>
          </div>
          <p className="tabular mt-5 text-3xl font-semibold tracking-tight">
            {formatMoney(Math.ceil((due * 100) / people) / 100)}
          </p>
          <p className="mt-1 text-[13px] text-ink-soft">
            {t('each · one bill,')} {people} {t('payments')}
          </p>
        </div>
      ) : (
        <>
          <p className="mb-3 text-[13px] text-ink-soft">
            {t('Choose what goes on the new bill. The rest stays here.')}
          </p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {lines.map((line) => {
              // loose quantities, like 0.25 kg, move as a whole
              const step = Number.isInteger(line.quantity) ? 1 : line.quantity;
              const count = moving[line.id] ?? 0;
              return (
                <li key={line.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1 text-[13px]">
                    {line.itemName}
                    {line.variantName && (
                      <span className="text-ink-faint"> · {line.variantName}</span>
                    )}
                  </span>
                  <button
                    className="grid size-9 place-items-center rounded-lg border border-line disabled:opacity-35"
                    aria-label={t('Less {0}', line.itemName)}
                    disabled={!count}
                    onClick={() => move(line, -step)}
                  >
                    <Minus className="size-3.5" />
                  </button>
                  <span className="tabular w-12 text-center text-[13px]">
                    {count} / {line.quantity}
                  </span>
                  <button
                    className="grid size-9 place-items-center rounded-lg border border-line disabled:opacity-35"
                    aria-label={t('More {0}', line.itemName)}
                    disabled={count >= line.quantity}
                    onClick={() => move(line, step)}
                  >
                    <Plus className="size-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Sheet>
  );
}

export function JoinDialog({
  open,
  orders,
  busy,
  onClose,
  onJoin,
}: {
  open: boolean;
  /** the other open orders */
  orders: Order[];
  busy: boolean;
  onClose: () => void;
  onJoin: (from: Order) => void;
}) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Join another table')}
      description={t('Its dishes come onto this bill and that table becomes free.')}
    >
      {orders.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-ink-faint">{t('No other open orders')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {orders.map((o) => (
            <button
              key={o.id}
              disabled={busy}
              onClick={() => onJoin(o)}
              className="rounded-xl border border-line p-3 text-left transition-colors hover:border-line-strong disabled:opacity-35"
            >
              <span className="block text-sm font-medium">
                {o.table ? t('Table {0}', o.table.name) : t(ORDER_TYPES[o.type])}
              </span>
              <span className="tabular block text-xs text-ink-faint">
                #{o.orderNo} · {formatMoney(o.grandTotal)}
              </span>
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

function useBillLink(order: Order, enabled = true) {
  return useQuery({
    queryKey: ['bill-link', order.id],
    queryFn: () => api<{ url: string; whatsapp: boolean }>(`/orders/${order.id}/share`),
    enabled: enabled && Boolean(order.invoice),
    // the address never changes, but the owner can turn sending on or off
    staleTime: 60_000,
  });
}

export function SendBillDialog({
  order,
  business,
  open,
  onClose,
}: {
  order: Order;
  business: string;
  open: boolean;
  onClose: () => void;
}) {
  const link = useBillLink(order, open);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('Send bill on WhatsApp')}
      description={
        link.data?.whatsapp
          ? t('The guest gets a message with the link to this bill.')
          : t('Opens WhatsApp on this device with the message ready. You press send.')
      }
    >
      <SendBill order={order} business={business} onOpened={onClose} />
    </Sheet>
  );
}

/** The guest's number and the buttons; also part of taking a payment. */
export function SendBill({
  order,
  business,
  onOpened,
}: {
  order: Order;
  business: string;
  /** staff went on to WhatsApp itself */
  onOpened?: () => void;
}) {
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(order.customerPhone ?? '');
  const link = useBillLink(order);
  const canSend = link.data?.whatsapp ?? false;
  const path = `/orders/${order.id}/share/whatsapp`;
  const sent = useQuery({
    queryKey: ['bill-message', order.id],
    queryFn: () => api<BillMessage | null>(path),
    enabled: canSend,
    refetchInterval: (query) => (query.state.data?.status === 'SENDING' ? 2500 : false),
  });
  const send = useMutation({
    mutationFn: () => api<BillMessage>(path, { method: 'POST', body: { phone } }),
    onMutate: () => queryClient.cancelQueries({ queryKey: ['bill-message', order.id] }),
    onSuccess: (message) => queryClient.setQueryData(['bill-message', order.id], message),
  });
  const sending = send.isPending || sent.data?.status === 'SENDING';
  const validPhone = /^[6-9]\d{9}$/.test(phone);
  const url = link.data?.url;
  const text = `${business}: your bill of ${formatMoney(order.grandTotal)}. ${url}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url!);
      toast.success(t('Link copied'));
    } catch {
      toast.error(t('Could not copy the link'));
    }
  }

  if (link.isError)
    return (
      <p role="alert" className="text-[13px] text-danger">
        {errorMessage(link.error)}
      </p>
    );
  if (!url)
    return (
      <div className="grid place-items-center py-10 text-ink-faint">
        <Spinner />
      </div>
    );
  return (
    <div className="space-y-5">
      <Field
        label={t('Guest’s mobile number')}
        optional={!canSend}
        hint={canSend ? undefined : t('Empty: pick the chat in WhatsApp')}
      >
        {(id) => (
          <Input
            id={id}
            value={phone}
            inputMode="numeric"
            className="tabular"
            disabled={sending}
            onChange={(e) => {
              send.reset();
              setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
            }}
          />
        )}
      </Field>
      {canSend && (
        <div className="space-y-3">
          <Button
            size="lg"
            className="w-full"
            loading={sending}
            disabled={!validPhone || sent.isPending}
            onClick={() => send.mutate()}
          >
            <Send className="size-4" /> {t('Send')}
          </Button>
          <SendStatus
            message={send.isPending || send.isError ? null : (sent.data ?? null)}
            error={send.error}
          />
        </div>
      )}
      <div className="flex gap-2">
        <a
          href={`https://wa.me/${phone.length === 10 ? `91${phone}` : ''}?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpened}
          className={cn(
            'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-medium',
            canSend
              ? 'border border-line-strong hover:bg-ink/[0.04]'
              : 'bg-ink text-on-ink hover:bg-ink/85',
          )}
        >
          <MessageCircle className="size-4" /> {t('Open WhatsApp')}
        </a>
        <Button variant="secondary" size="lg" onClick={copy} aria-label={t('Copy link')}>
          <Copy className="size-4" />
        </Button>
      </div>
      <p className="text-xs text-ink-faint">
        {t('Anyone with the link can see this bill for 90 days.')}
      </p>
    </div>
  );
}

/** How the last message about this bill went. */
function SendStatus({ message, error }: { message: BillMessage | null; error: Error | null }) {
  if (error)
    return (
      <p role="alert" className="text-[13px] text-danger">
        {t(errorMessage(error))}
      </p>
    );
  if (!message) return null;
  const { status, to } = message;
  const time = new Date(message.at).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  if (status === 'SENDING')
    return (
      <p role="status" className="text-[13px] text-ink-soft">
        {t('Sending can take a minute. You can close this and keep billing.')}
      </p>
    );
  if (status === 'SENT')
    return (
      <p role="status" className="flex items-center gap-1.5 text-[13px] text-veg">
        <Check className="size-4 shrink-0" /> {t('Sent to the number ending {0}, {1}', to, time)}
      </p>
    );
  return (
    <p role="alert" className="text-[13px] text-danger">
      {status === 'UNKNOWN'
        ? t(
            'No answer for the number ending {0}. The message may have gone: check on WhatsApp before you send it again.',
            to,
          )
        : t('Not sent to the number ending {0}.', to) + ' ' + t(message.error ?? '')}
    </p>
  );
}
