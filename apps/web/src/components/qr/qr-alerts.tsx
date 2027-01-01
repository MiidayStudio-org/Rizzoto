/*
 * YEH FILE KYA KARTI HAI: QR order aur waiter call ka alert. Jab tak koi jawab na de, ghanti bajti
 *   rehti hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - alertsOf: orders aur calls ko ek alert list mein badalta hai
 * - countOf: kitne alert hain, woh likhta hai
 * - QrAlerts: alert ki patti, ghanti aur list
 * - unlock: browser mein awaaz chalu karta hai
 * - play: ghanti bajata hai aur phone vibrate karta hai
 * - useAnswer: waiter call ko "ho gaya" karta hai
 * - refresh: calls aur orders ka data dobara mangwata hai
 * - RequestCard: ek QR order, Accept aur Reject ke saath
 * - refresh: orders aur kitchen ka data dobara mangwata hai
 * - done: jawab dene par order ko list se hata deta hai
 * - failed: galti dikhakar data refresh karta hai
 * - NoticePermission: notification chalu karne ka button
 * - useTitleFlash: browser tab ka naam badal-badal kar dhyaan kheenchta hai
 * - useBackgroundNotice: screen peeche ho to system notification bhejta hai
 * - check: notification bhejni hai ya nahi dekhta hai
 * - pieces: order mein kitni dishes hain, woh likhta hai
 * - tablesOf: alert wali tables ke naam deta hai
 * - waited: guest kitni der se intezaar kar raha hai
 */

'use client';

import { formatMoney, type QrRequest, type TableCallNotice } from '@pos/shared';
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
import { t } from '@/lib/lang';
import type { Kot } from '@/lib/pos-types';
import { printKot } from '@/lib/print';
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

function alertsOf({ requests, calls = [] }: Waiting): Alert[] {
  return [
    ...requests.map((r) => ({
      id: r.id,
      table: r.table.name,
      title: t('New QR order · Table {0}', r.table.name),
      detail: pieces(r),
      createdAt: r.createdAt,
      isOrder: true,
    })),
    ...calls.map((c) => ({
      id: c.id,
      table: c.table.name,
      title:
        c.kind === 'BILL'
          ? t('Table {0} wants the bill', c.table.name)
          : t('Table {0} is calling a waiter', c.table.name),
      detail: c.kind === 'BILL' ? t('Print it and take it there') : t('Someone please go there'),
      createdAt: c.createdAt,
      answer: {
        label: c.kind === 'BILL' ? t('Bill is coming') : t('Going now'),
        path: `/table-calls/${c.id}/done`,
      },
    })),
  ].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

const countOf = (alerts: Alert[]) =>
  `${alerts.length} ${alerts.every((a) => a.isOrder) ? 'QR order' : 'alert'}${alerts.length > 1 ? 's' : ''}`;

/**
 * Guests' QR orders and calls, on whatever screen staff have open. It keeps ringing until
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
    refetchInterval: (query) => {
      if (!query.state.data?.enabled) return 5 * 60_000;
      // a visible live screen hears about new ones; a hidden one has to ask
      return live && document.visibilityState === 'visible' ? 60_000 : 15_000;
    },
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
                  {count === 1 ? oldest.detail : t('Table {0}', tablesOf(alerts))}
                  {t(' · waiting ')}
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
                  {t('In 1 min')}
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
                      ? t('See order')
                      : t('See all')}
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
                  <VolumeX className="size-4" />{' '}
                  {t('Sound is off in this browser. Tap to turn it on')}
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
        title={t('From your tables')}
        description={t('Before accepting an order, check that the guests are at the table.')}
      >
        <div className="space-y-4">
          <NoticePermission />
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
    onSuccess: ({ kots, printKot: paper }) => {
      if (paper) kots.forEach(printKot);
      toast.success(
        t('Table {0}: KOT {1} sent', request.table.name, kots.map((k) => `#${k.kotNo}`).join(', ')),
      );
      done();
    },
    onError: failed,
  });
  const reject = useMutation({
    mutationFn: (why: string) =>
      api(`/qr-orders/${request.id}/reject`, { method: 'POST', body: { reason: why } }),
    onSuccess: () => {
      toast.success(t('Table {0}: order rejected', request.table.name));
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
        <h3 className="text-lg font-semibold tracking-tight">
          {t('Table')} {request.table.name}
        </h3>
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
          <p className="mb-2 text-[13px] font-medium">{t('Why? The guest will see this.')}</p>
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
            placeholder={t('Reason')}
            aria-label={t('Reason')}
          />
          <div className="mt-3 flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={busy}
              onClick={() => setRejecting(false)}
            >
              {t('Back')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              className="flex-1"
              loading={reject.isPending}
              disabled={reason.trim().length < 3}
            >
              {t('Reject order')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button variant="secondary" size="lg" disabled={busy} onClick={() => setRejecting(true)}>
            {t('Reject')}
          </Button>
          <Button
            size="lg"
            className="flex-1"
            loading={accept.isPending}
            onClick={() => accept.mutate()}
          >
            {t('Accept and send to kitchen')}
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
      {t('Also alert me while I use another window or app')}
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
  return t('{0} item{1}', n, n > 1 ? 's' : '');
}

const tablesOf = (alerts: Alert[]) => [...new Set(alerts.map((a) => a.table))].join(', ');

function waited(r: { createdAt: string }, now: number) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(r.createdAt)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
