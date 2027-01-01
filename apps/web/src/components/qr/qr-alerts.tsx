'use client';

import {
  formatMoney,
  type OnlinePaymentNotice,
  type QrRequest,
  type TableCallNotice,
} from '@pos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { BellRing, VolumeX } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { FoodMark } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api';
import type { Kot } from '@/lib/pos-types';
import { kotHtml, printHtml } from '@/lib/print';
import { ring, soundBlocked, unlockSound } from '@/lib/ring';
import { useSession } from '@/lib/session';

const RING_EVERY = 4_000;
const SNOOZE = 60_000;
const NOTIFY_EVERY = 60_000;
const NONE: Alert[] = [];

type Waiting = {
  enabled: boolean;
  requests: QrRequest[];
  calls?: TableCallNotice[];
  payments?: OnlinePaymentNotice[];
};

/** Anything a table needs from staff, in the words of the banner. */
type Alert = {
  id: string;
  table: string;
  title: string;
  detail: string;
  createdAt: string;
  isOrder?: boolean;
  /** answered with one tap, without opening the list */
  answer?: { label: string; path: string };
};

function alertsOf({ requests, calls = [], payments = [] }: Waiting): Alert[] {
  return [
    ...requests.map((r) => ({
      id: r.id,
      table: r.table.name,
      title: `New QR order · Table ${r.table.name}`,
      detail: pieces(r),
      createdAt: r.createdAt,
      isOrder: true,
    })),
    ...calls.map((c) => ({
      id: c.id,
      table: c.table.name,
      title:
        c.kind === 'BILL'
          ? `Table ${c.table.name} wants the bill`
          : `Table ${c.table.name} is calling a waiter`,
      detail: c.kind === 'BILL' ? 'Print it and take it there' : 'Someone please go there',
      createdAt: c.createdAt,
      answer: {
        label: c.kind === 'BILL' ? 'Bill is coming' : 'Going now',
        path: `/table-calls/${c.id}/done`,
      },
    })),
    ...payments.map((p) => ({
      id: p.id,
      table: p.table.name,
      title: p.problem
        ? `Check online payment · Table ${p.table.name}`
        : `Table ${p.table.name} paid ${formatMoney(p.amount)} online`,
      detail: p.problem ?? (p.test ? 'Test payment, no real money' : 'The bill is settled'),
      createdAt: p.createdAt,
      answer: p.problem ? undefined : { label: 'OK', path: `/online-payments/${p.id}/seen` },
    })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const countOf = (alerts: Alert[]) =>
  `${alerts.length} ${alerts.every((a) => a.isOrder) ? 'QR order' : 'alert'}${alerts.length > 1 ? 's' : ''}`;

/**
 * Guests' QR orders, calls and payments, on whatever screen staff have open. It keeps ringing until
 * someone answers, because whoever is free may not be looking at the screen.
 * `live`: the screen also gets instant updates, so this asks less often.
 */
export function QrAlerts({ live = false }: { live?: boolean }) {
  const { outletId, can } = useSession();
  const [open, setOpen] = useState(false);
  const [snooze, setSnooze] = useState<{ until: number; ids: string[] }>();
  const [blocked, setBlocked] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const { data } = useQuery({
    queryKey: ['qr-orders', outletId],
    queryFn: () => api<Waiting>(`/qr-orders?outletId=${outletId}`),
    enabled: Boolean(outletId) && can('order.take'),
    // without codes only now and then, as someone may make them on another screen
    refetchInterval: (query) => (query.state.data?.enabled ? (live ? 15_000 : 10_000) : 5 * 60_000),
    // the till may be behind another window
    refetchIntervalInBackground: true,
  });
  const requests = data?.requests ?? [];
  const alerts = useMemo(() => (data ? alertsOf(data) : []), [data]);
  const count = alerts.length;
  const answer = useAnswer();

  // a new order breaks the silence
  const quiet = Boolean(
    snooze && snooze.until > now && alerts.every((a) => snooze.ids.includes(a.id)),
  );
  const alerting = count > 0 && !open && !quiet;

  useEffect(() => {
    if (!count) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [count]);

  useEffect(() => {
    if (!count) setOpen(false);
  }, [count]);

  useEffect(() => {
    const unlock = () => unlockSound();
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (!alerting) return;
    const play = () => {
      ring();
      navigator.vibrate?.([300, 120, 300]);
      // resuming takes a moment
      setTimeout(() => setBlocked(soundBlocked()), 300);
    };
    play();
    const timer = setInterval(play, RING_EVERY);
    return () => clearInterval(timer);
  }, [alerting]);

  useTitleFlash(alerting ? `🔔 ${countOf(alerts)}` : null);
  useBackgroundNotice(alerting ? alerts : NONE);

  const oldest = alerts[0];
  return (
    <>
      <AnimatePresence>
        {alerting && oldest && (
          <m.div
            role="alert"
            className="fixed inset-x-2 top-2 z-[60] mx-auto max-w-2xl rounded-2xl bg-[#c4320a] text-white shadow-2xl shadow-black/30"
            initial={{ y: -90 }}
            animate={{ y: 0 }}
            exit={{ y: -90, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 480, damping: 32 }}
          >
            <span className="pointer-events-none absolute -inset-2 animate-pulse rounded-3xl border-4 border-danger [animation-duration:1s]" />
            <div className="relative flex flex-wrap items-center gap-x-4 gap-y-3 p-3 sm:p-4">
              <BellRing className="size-7 shrink-0 animate-bounce" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-lg leading-tight font-semibold">
                  {count === 1 ? oldest.title : `${countOf(alerts)} waiting`}
                </p>
                <p className="truncate text-sm text-white/90">
                  {count === 1 ? oldest.detail : `Table ${tablesOf(alerts)}`}
                  {' · waiting '}
                  {waited(oldest, now)}
                </p>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <button
                  onClick={() =>
                    setSnooze({ until: Date.now() + SNOOZE, ids: alerts.map((a) => a.id) })
                  }
                  className="h-11 rounded-xl border border-white/40 px-3 text-[13px] font-medium hover:bg-white/10"
                >
                  In 1 min
                </button>
                <button
                  onClick={() =>
                    count === 1 && oldest.answer
                      ? answer.mutate({ id: oldest.id, path: oldest.answer.path })
                      : setOpen(true)
                  }
                  disabled={answer.isPending}
                  className="h-11 flex-1 rounded-xl bg-white px-5 text-[15px] font-semibold text-[#8f2206] hover:bg-white/90 disabled:opacity-60 sm:flex-none"
                >
                  {count === 1 && oldest.answer
                    ? oldest.answer.label
                    : alerts.every((a) => a.isOrder)
                      ? 'See order'
                      : 'See all'}
                </button>
              </div>
              {blocked && (
                <button
                  onClick={() => {
                    unlockSound();
                    ring();
                    setBlocked(false);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-black/20 py-2 text-[13px] font-medium"
                >
                  <VolumeX className="size-4" /> Sound is off in this browser. Tap to turn it on
                </button>
              )}
            </div>
          </m.div>
        )}
        {quiet && !open && (
          <m.button
            className="fixed bottom-4 left-4 z-[60] flex h-11 items-center gap-2 rounded-full bg-[#c4320a] px-4 text-sm font-semibold text-white shadow-lg"
            onClick={() => setOpen(true)}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
          >
            <BellRing className="size-4" /> {countOf(alerts)}
          </m.button>
        )}
      </AnimatePresence>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="From your tables"
        description="Before accepting an order, check that the guests are at the table."
      >
        <div className="space-y-4">
          <NoticePermission />
          {data?.payments?.map((p) => (
            <PaymentCard key={p.id} payment={p} waiting={waited(p, now)} />
          ))}
          {alerts
            .filter((a) => data?.calls?.some((c) => c.id === a.id))
            .map((a) => (
              <section key={a.id} className="rounded-2xl border border-line p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-[15px] font-semibold">{a.title}</h3>
                  <span className="tabular text-xs text-ink-faint">{waited(a, now)}</span>
                </div>
                <Button
                  size="lg"
                  className="mt-3 w-full"
                  disabled={answer.isPending}
                  onClick={() => answer.mutate({ id: a.id, path: a.answer!.path })}
                >
                  {a.answer!.label}
                </Button>
              </section>
            ))}
          {requests.map((r) => (
            <RequestCard key={r.id} request={r} waiting={waited(r, now)} />
          ))}
        </div>
      </Sheet>
    </>
  );
}

/** Takes an alert off this screen at once; the refresh confirms it. */
function useAnswer() {
  const { outletId } = useSession();
  const queryClient = useQueryClient();
  const refresh = () => {
    for (const key of ['qr-orders', 'orders-active', 'order', 'shift'])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };
  return useMutation({
    mutationFn: ({ path }: { id: string; path: string }) => api(path, { method: 'POST' }),
    onSuccess: (_, { id }) => {
      queryClient.setQueryData<Waiting>(
        ['qr-orders', outletId],
        (old) =>
          old && {
            ...old,
            calls: old.calls?.filter((c) => c.id !== id),
            payments: old.payments?.filter((p) => p.id !== id),
          },
      );
      refresh();
    },
    onError: (err) => {
      toast.error(errorMessage(err));
      refresh();
    },
  });
}

function PaymentCard({ payment, waiting }: { payment: OnlinePaymentNotice; waiting: string }) {
  const { can } = useSession();
  const answer = useAnswer();
  const send = (what: 'seen' | 'retry' | 'handled') =>
    answer.mutate({ id: payment.id, path: `/online-payments/${payment.id}/${what}` });

  return (
    <section
      aria-label={`Online payment, table ${payment.table.name}`}
      className="rounded-2xl border border-line p-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[15px] font-semibold">
          Table {payment.table.name} paid {formatMoney(payment.amount)} online
        </h3>
        <span className="tabular text-xs text-ink-faint">{waiting}</span>
      </div>
      {payment.test && (
        <p className="mt-1 text-[13px] font-medium text-danger">Test payment, no real money</p>
      )}
      <p className="mt-1 text-[13px] break-words text-ink-soft">
        {payment.problem ? (
          <>
            {payment.problem}, so this money is not on any bill. If the guest still has to pay,
            print the bill and add it. If not, refund it in Razorpay. Payment: {payment.reference}
          </>
        ) : (
          'The bill is settled.'
        )}
      </p>
      {!payment.problem ? (
        <Button className="mt-3 w-full" loading={answer.isPending} onClick={() => send('seen')}>
          OK
        </Button>
      ) : can('bill.settle') ? (
        <div className="mt-3 flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={answer.isPending}
            onClick={() => {
              if (window.confirm('Has this payment been refunded or settled? It leaves this list.'))
                send('handled');
            }}
          >
            It is sorted out
          </Button>
          <Button className="flex-1" disabled={answer.isPending} onClick={() => send('retry')}>
            Add to the bill
          </Button>
        </div>
      ) : (
        <p className="mt-2 text-[13px] font-medium">Please tell the cashier.</p>
      )}
    </section>
  );
}

function RequestCard({ request, waiting }: { request: QrRequest; waiting: string }) {
  const { outletId } = useSession();
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');

  const refresh = () => {
    for (const key of ['qr-orders', 'orders-active', 'order', 'kitchen'])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };
  // answered: take it off at once, the refresh confirms it
  const done = () => {
    queryClient.setQueryData<Waiting>(
      ['qr-orders', outletId],
      (old) => old && { ...old, requests: old.requests.filter((r) => r.id !== request.id) },
    );
    refresh();
  };
  const failed = (err: unknown) => {
    toast.error(errorMessage(err));
    refresh();
  };

  const accept = useMutation({
    mutationFn: () =>
      api<{ kots: Kot[]; printKot: boolean }>(`/qr-orders/${request.id}/accept`, {
        method: 'POST',
      }),
    onSuccess: ({ kots, printKot }) => {
      if (printKot) kots.forEach((k) => printHtml(kotHtml(k), 'kot'));
      toast.success(
        `Table ${request.table.name}: KOT ${kots.map((k) => `#${k.kotNo}`).join(', ')} sent`,
      );
      done();
    },
    onError: failed,
  });
  const reject = useMutation({
    mutationFn: (why: string) =>
      api(`/qr-orders/${request.id}/reject`, { method: 'POST', body: { reason: why } }),
    onSuccess: () => {
      toast.success(`Table ${request.table.name}: order rejected`);
      done();
    },
    onError: failed,
  });
  const busy = accept.isPending || reject.isPending;

  return (
    <section
      aria-label={`QR order, table ${request.table.name}`}
      className="rounded-2xl border border-line p-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-lg font-semibold tracking-tight">Table {request.table.name}</h3>
        <span className="tabular text-xs text-ink-faint">{waiting}</span>
      </div>
      {request.guestName && <p className="text-[13px] text-ink-soft">{request.guestName}</p>}

      <ul className="my-3 space-y-2 border-y border-line py-3">
        {request.lines.map((line) => (
          <li key={line.id} className="flex gap-3 text-sm">
            <span className="tabular w-7 shrink-0 font-semibold">{line.quantity}×</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <FoodMark type={line.foodType} />
                {line.name}
                {line.variantName && ` (${line.variantName})`}
              </span>
              {line.addOns.length > 0 && (
                <span className="block text-xs text-ink-faint">+ {line.addOns.join(', ')}</span>
              )}
              {line.notes && (
                <span className="block text-xs font-medium text-danger">“{line.notes}”</span>
              )}
            </span>
            <span className="tabular shrink-0 text-[13px] text-ink-soft">
              {formatMoney(line.price * line.quantity)}
            </span>
          </li>
        ))}
      </ul>

      {rejecting ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (reason.trim().length >= 3) reject.mutate(reason.trim());
          }}
        >
          <p className="mb-2 text-[13px] font-medium">Why? The guest will see this.</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {['An item is not available', 'Kitchen is closed', 'Please ask the staff'].map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className="rounded-full border border-line px-2.5 py-1 text-xs text-ink-soft hover:border-line-strong hover:text-ink"
              >
                {r}
              </button>
            ))}
          </div>
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={200}
            placeholder="Reason"
            aria-label="Reason"
          />
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() => setRejecting(false)}
            >
              Back
            </Button>
            <Button
              type="submit"
              variant="danger"
              className="flex-1"
              loading={reject.isPending}
              disabled={reason.trim().length < 3}
            >
              Reject order
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => setRejecting(true)}>
            Reject
          </Button>
          <Button
            size="lg"
            className="flex-1"
            loading={accept.isPending}
            onClick={() => accept.mutate()}
          >
            Accept and send to kitchen
          </Button>
        </div>
      )}
    </section>
  );
}

/** Asked for with a button: browsers ignore the question without a tap. */
function NoticePermission() {
  const [state, setState] = useState<NotificationPermission | 'none'>('none');
  useEffect(() => {
    if ('Notification' in window) setState(Notification.permission);
  }, []);
  if (state !== 'default') return null;
  return (
    <button
      onClick={() => void Notification.requestPermission().then(setState)}
      className="w-full rounded-xl border border-dashed border-line-strong px-3 py-2.5 text-left text-[13px] text-ink-soft hover:text-ink"
    >
      Also alert me while I use another window or app
    </button>
  );
}

function useTitleFlash(text: string | null) {
  useEffect(() => {
    if (!text) return;
    let title = document.title;
    const timer = setInterval(() => {
      if (document.title === text) document.title = title;
      else {
        title = document.title; // may have changed with the page
        document.title = text;
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      if (document.title === text) document.title = title;
    };
  }, [text]);
}

/** A system notification while the screen is behind something else. */
function useBackgroundNotice(alerts: Alert[]) {
  const told = useRef<{ ids: string; at: number }>({ ids: '', at: 0 });
  useEffect(() => {
    if (!alerts.length) return;
    const ids = alerts.map((a) => a.id).join();
    const check = () => {
      if (document.visibilityState === 'visible') return;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      if (told.current.ids === ids && Date.now() - told.current.at < NOTIFY_EVERY) return;
      told.current = { ids, at: Date.now() };
      const title = alerts.length === 1 ? alerts[0].title : `${countOf(alerts)} waiting`;
      const options = {
        body: alerts.map((a) => (alerts.length === 1 ? a.detail : a.title)).join('\n'),
        tag: 'qr-orders',
        renotify: true,
        requireInteraction: true,
        vibrate: [300, 120, 300],
        icon: '/favicon.svg',
      };
      // phones only allow notifications through the service worker
      void navigator.serviceWorker
        ?.getRegistration()
        .then((sw) => sw?.showNotification(title, options))
        .catch(() => {});
    };
    check();
    const timer = setInterval(check, 5000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [alerts]);
}

function pieces(r: QrRequest) {
  const n = r.lines.reduce((sum, l) => sum + l.quantity, 0);
  return `${n} item${n > 1 ? 's' : ''}`;
}

const tablesOf = (alerts: Alert[]) => [...new Set(alerts.map((a) => a.table))].join(', ');

function waited(r: { createdAt: string }, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(r.createdAt)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
