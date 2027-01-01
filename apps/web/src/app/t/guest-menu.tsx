/*
 * YEH FILE KYA KARTI HAI: Table ka QR scan karne par guest ko dikhne wali screen: menu, cart, order,
 *   waiter call aur bill.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class GuestError: guest ki request fail hone ka error
 * - call: guest wale API ko request bhejta hai (staff login se alag)
 * - GuestMenu: QR ke code se menu kholta hai
 * - Menu: menu, search aur cart dikhata hai
 * - unit: cart ki ek dish ka daam nikaalta hai
 * - setCart: cart badalta hai
 * - add: dish cart mein daalta hai; wahi ho to quantity badhata hai
 * - change: cart ki dish ki quantity ghatata ya badhata hai
 * - Row: total ki ek line
 * - Stepper: + aur - wala button
 * - Visit: waiter bulane, bill maangne aur bill dekhne ka hissa
 * - keep: guest ke visit ka naya data yaad rakhta hai
 * - finished: batata hai ki order poora ho chuka hai ya nahi
 * - SentOrders: bheje hue orders ka haal dikhata hai
 * - useSaved: cart aur orders ko phone mein yaad rakhta hai
 */

'use client';

import {
  calculateBill,
  formatMoney,
  orderEngine,
  type PosItem,
  type QrMenu,
  type QrOrderState,
  type QrVisit,
  type TableCallKind,
} from '@pos/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCircle2,
  ChefHat,
  Clock,
  Minus,
  Plus,
  ReceiptText,
  Search,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ItemPicker } from '@/app/pos/item-picker';
import { LangToggle } from '@/components/lang-toggle';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/field';
import { FoodMark, Skeleton } from '@/components/ui/misc';
import { Dialog, Sheet } from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/cn';
import { newId } from '@/lib/id';
import { t } from '@/lib/lang';

const { priceOf } = orderEngine;
/** An order from an earlier visit is of no interest. */
const KEEP_SENT = 4 * 60 * 60_000;
const MAX_LINES = 30;
const MAX_EACH = 20;

type CartLine = {
  key: string;
  itemId: string;
  variantId?: string;
  optionIds: string[];
  quantity: number;
  notes?: string;
};
type Saved = {
  guestId: string;
  name: string;
  cart: CartLine[];
  /** id of the order being sent; kept until the server has it, so a retry is not a second order */
  sending?: string;
  sent: { id: string; at: number }[];
};

class GuestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// not lib/api: that one belongs to the staff app and its session
async function call<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/qr/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new GuestError(t('No internet connection. Please try again.'), 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new GuestError(
      res.status < 500 && message ? message : t('Something went wrong. Please try again.'),
      res.status,
    );
  }
  return data as T;
}

export function GuestMenu() {
  const [code, setCode] = useState<string | null>();
  useEffect(() => setCode(new URLSearchParams(window.location.search).get('c')), []);

  const menu = useQuery({
    queryKey: ['qr-menu', code],
    queryFn: () => call<QrMenu>(encodeURIComponent(code!)),
    enabled: Boolean(code),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: (count, err) => count < 2 && !(err instanceof GuestError && err.status === 404),
  });

  const invalid = code === null || (menu.error instanceof GuestError && menu.error.status === 404);
  if (invalid || (menu.isError && !menu.data)) {
    return (
      <main className="grid min-h-dvh content-center justify-items-center gap-4 px-8 text-center">
        <p role="alert" className="max-w-xs text-sm text-ink-soft">
          {invalid
            ? t('This QR code is no longer in use. Please ask the staff for the menu.')
            : menu.error?.message}
        </p>
        {!invalid && <Button onClick={() => menu.refetch()}>{t('Try again')}</Button>}
      </main>
    );
  }
  if (!code || !menu.data) {
    return (
      <main className="mx-auto max-w-xl space-y-3 p-4" aria-label={t('Loading the menu')}>
        <Skeleton className="h-16" />
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-2xl" />
        ))}
      </main>
    );
  }
  return <Menu code={code} menu={menu.data} refresh={() => void menu.refetch()} />;
}

function Menu({ code, menu, refresh }: { code: string; menu: QrMenu; refresh: () => void }) {
  const [saved, save] = useSaved(code);
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [picking, setPicking] = useState<PosItem | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [photo, setPhoto] = useState<PosItem | null>(null);

  const byId = useMemo(() => new Map(menu.items.map((i) => [i.id, i])), [menu.items]);
  // a dish taken off the menu since drops out of the cart
  const cart = saved.cart.filter((l) => {
    const item = byId.get(l.itemId);
    return item && (!item.hasVariants || item.variants.some((v) => v.id === l.variantId));
  });
  const count = cart.reduce((sum, l) => sum + l.quantity, 0);

  const unit = (line: CartLine) => {
    const item = byId.get(line.itemId)!;
    return (
      priceOf(item, line.variantId, 'DINE_IN') +
      item.modifierGroups
        .flatMap((g) => g.options)
        .filter((o) => line.optionIds.includes(o.id))
        .reduce((sum, o) => sum + Number(o.price), 0)
    );
  };
  const bill = calculateBill({
    lines: cart.map((l) => ({
      key: l.key,
      unitPrice: unit(l),
      quantity: l.quantity,
      taxes: byId.get(l.itemId)!.taxes.map((t) => ({ name: t.name, rate: Number(t.rate) })),
    })),
    discount: null,
    serviceChargePercent: menu.outlet.serviceChargePercent,
    serviceChargeTaxed: menu.outlet.serviceChargeTaxed,
    priceIncludesTax: menu.outlet.priceIncludesTax,
  });

  const sections = useMemo(() => {
    const q = search.trim().toLowerCase();
    const shown = menu.items.filter(
      (i) => (!vegOnly || i.foodType === 'VEG') && (!q || i.name.toLowerCase().includes(q)),
    );
    return menu.categories
      .map((c) => ({ ...c, items: shown.filter((i) => i.categoryId === c.id) }))
      .filter((c) => c.items.length);
  }, [menu, search, vegOnly]);

  // the cart changed, so what is sent next is a different order
  const setCart = (next: CartLine[]) => save({ cart: next, sending: undefined });
  const add = (item: PosItem, pick: Omit<CartLine, 'key' | 'itemId'>) => {
    const same = cart.find(
      (l) =>
        l.itemId === item.id &&
        l.variantId === pick.variantId &&
        (l.notes ?? '') === (pick.notes ?? '') &&
        [...l.optionIds].sort().join() === [...pick.optionIds].sort().join(),
    );
    if (!same && cart.length >= MAX_LINES) return toast.error(t('Please send this order first'));
    setCart(
      same
        ? cart.map((l) =>
            l === same ? { ...l, quantity: Math.min(MAX_EACH, l.quantity + pick.quantity) } : l,
          )
        : [
            ...cart,
            {
              ...pick,
              quantity: Math.min(MAX_EACH, pick.quantity),
              key: newId(),
              itemId: item.id,
            },
          ],
    );
  };
  const change = (line: CartLine, by: number) =>
    setCart(
      cart
        .map((l) =>
          l.key === line.key ? { ...l, quantity: Math.min(MAX_EACH, l.quantity + by) } : l,
        )
        .filter((l) => l.quantity > 0),
    );

  const send = useMutation({
    mutationFn: async () => {
      const id = saved.sending ?? newId();
      save({ sending: id });
      return call<QrOrderState>(`${encodeURIComponent(code)}/orders`, {
        id,
        guestId: saved.guestId,
        guestName: saved.name.trim() || undefined,
        items: cart.map((l) => ({
          menuItemId: l.itemId,
          variantId: l.variantId,
          modifierOptionIds: l.optionIds,
          quantity: l.quantity,
          notes: l.notes,
        })),
      });
    },
    onSuccess: ({ id }) => {
      save({ cart: [], sending: undefined, sent: [{ id, at: Date.now() }, ...saved.sent] });
      setCartOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    onError: (err) => {
      toast.error(err.message);
      refresh(); // something may have just sold out
    },
  });

  return (
    <main className="mx-auto min-h-dvh max-w-xl pb-28">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-semibold tracking-tight">{menu.outlet.name}</h1>
          <LangToggle className="-my-1 border border-line" />
        </div>
        <p className="mt-0.5 text-sm text-ink-soft">
          {t('Table')} {menu.table.name}
        </p>
        {!menu.accepting && (
          <p role="status" className="mt-3 rounded-xl bg-danger/[0.08] px-3 py-2.5 text-[13px]">
            {t('Ordering from the phone is paused right now. Please order with the staff.')}
          </p>
        )}
        <Visit code={code} guestId={saved.guestId} ordered={saved.sent.length > 0} />
        <SentOrders code={code} sent={saved.sent} />
      </header>

      <div className="sticky top-0 z-10 space-y-3 border-b border-line bg-paper px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-faint" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search the menu')}
              aria-label={t('Search the menu')}
              className="pl-9"
            />
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <FoodMark type="VEG" /> {t('Veg')}
            <Switch checked={vegOnly} onChange={setVegOnly} label={t('Only vegetarian')} />
          </label>
        </div>
        <nav className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
          {sections.map((c) => (
            <a
              key={c.id}
              href={`#c-${c.id}`}
              onClick={(e) => {
                // keep ?c= as it is in the address
                e.preventDefault();
                document.getElementById(`c-${c.id}`)?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="shrink-0 rounded-full border border-line bg-card px-3 py-1.5 text-[13px] whitespace-nowrap"
            >
              {c.name}
            </a>
          ))}
        </nav>
      </div>

      {sections.length === 0 && (
        <p className="px-4 py-16 text-center text-sm text-ink-soft">{t('Nothing found.')}</p>
      )}
      {sections.map((c) => (
        <section key={c.id} id={`c-${c.id}`} className="scroll-mt-28 px-4 pt-6">
          <h2 className="mb-2 text-[15px] font-semibold">{c.name}</h2>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
            {c.items.map((item) => {
              const lines = cart.filter((l) => l.itemId === item.id);
              const inCart = lines.reduce((sum, l) => sum + l.quantity, 0);
              const simple = !item.hasVariants && item.modifierGroups.length === 0;
              const prices = item.hasVariants
                ? item.variants.map((v) => priceOf(item, v.id, 'DINE_IN'))
                : [priceOf(item, undefined, 'DINE_IN')];
              return (
                <li key={item.id} className="flex items-center gap-3 p-4">
                  {item.imageUrl && (
                    <button
                      onClick={() => setPhoto(item)}
                      className={cn('shrink-0', item.outOfStock && 'opacity-50')}
                      aria-label={t('Photo of {0}', item.name)}
                    >
                      <img
                        src={item.imageUrl}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        width={72}
                        height={72}
                        className="size-18 rounded-xl bg-line object-cover"
                      />
                    </button>
                  )}
                  <div className={cn('min-w-0 flex-1', item.outOfStock && 'opacity-50')}>
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <FoodMark type={item.foodType} /> {item.name}
                    </p>
                    <p className="tabular mt-1 text-[13px] text-ink-soft">
                      {prices.length > 1
                        ? t('from {0}', formatMoney(Math.min(...prices)))
                        : formatMoney(prices[0])}
                    </p>
                  </div>
                  {item.outOfStock ? (
                    <span className="text-xs text-ink-faint">{t('Not available')}</span>
                  ) : !menu.accepting ? null : simple && inCart ? (
                    <Stepper
                      name={item.name}
                      quantity={inCart}
                      onChange={(by) => change(lines[lines.length - 1], by)}
                    />
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-10 min-w-20"
                      aria-label={t('Add {0}', item.name)}
                      onClick={() =>
                        simple ? add(item, { optionIds: [], quantity: 1 }) : setPicking(item)
                      }
                    >
                      {t('Add')}
                      {inCart > 0 && ` · ${inCart}`}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {count > 0 && menu.accepting && (
        <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-paper via-paper to-transparent p-4">
          <Button
            size="lg"
            className="mx-auto flex h-14 w-full max-w-xl !justify-between"
            onClick={() => setCartOpen(true)}
          >
            <span>{t('{0} item{1}', count, count > 1 ? 's' : '')}</span>
            <span>
              {t('See order ·')} {formatMoney(bill.total)}
            </span>
          </Button>
        </div>
      )}

      <ItemPicker
        item={picking}
        orderType="DINE_IN"
        onClose={() => setPicking(null)}
        onAdd={(item, pick) => {
          add(item, pick);
          setPicking(null);
        }}
      />

      <Dialog
        open={photo !== null}
        onClose={() => setPhoto(null)}
        title={photo?.name ?? ''}
        actions={
          <Button variant="secondary" onClick={() => setPhoto(null)}>
            {t('Close')}
          </Button>
        }
      >
        {photo?.imageUrl && (
          <img src={photo.imageUrl} alt={photo.name} className="aspect-square w-full rounded-xl" />
        )}
      </Dialog>

      <Sheet
        open={cartOpen && count > 0}
        onClose={() => setCartOpen(false)}
        title={t('Your order')}
        description={t('Table {0}', menu.table.name)}
        footer={
          <Button
            size="lg"
            className="w-full"
            loading={send.isPending}
            disabled={cart.some((l) => byId.get(l.itemId)!.outOfStock)}
            onClick={() => send.mutate()}
          >
            {t('Send order ·')} {formatMoney(bill.total)}
          </Button>
        }
      >
        <ul className="divide-y divide-line">
          {cart.map((line) => {
            const item = byId.get(line.itemId)!;
            const details = [
              item.variants.find((v) => v.id === line.variantId)?.name,
              ...item.modifierGroups
                .flatMap((g) => g.options)
                .filter((o) => line.optionIds.includes(o.id))
                .map((o) => o.name),
              line.notes && `“${line.notes}”`,
            ].filter(Boolean);
            return (
              <li key={line.key} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{item.name}</p>
                  {details.length > 0 && (
                    <p className="text-xs text-ink-faint">{details.join(', ')}</p>
                  )}
                  {item.outOfStock ? (
                    <p className="text-xs text-danger">{t('Just sold out. Please remove it.')}</p>
                  ) : (
                    <p className="tabular text-[13px] text-ink-soft">
                      {formatMoney(unit(line) * line.quantity)}
                    </p>
                  )}
                </div>
                <Stepper
                  name={item.name}
                  quantity={line.quantity}
                  onChange={(by) => change(line, by)}
                />
              </li>
            );
          })}
        </ul>
        <dl className="tabular mt-4 space-y-1.5 border-t border-line pt-4 text-[13px] text-ink-soft">
          <Row label={t('Items')} value={bill.subtotal} />
          {bill.serviceCharge > 0 && <Row label={t('Service charge')} value={bill.serviceCharge} />}
          {bill.tax > 0 && (
            <Row
              label={menu.outlet.priceIncludesTax ? t('GST (included)') : 'GST'}
              value={bill.tax}
            />
          )}
          <Row label={t('Total')} value={bill.total} strong />
        </dl>
        <label className="mt-6 block text-[13px] font-medium">
          {t('Your name')} <span className="font-normal text-ink-faint">{t('(optional)')}</span>
          <Input
            className="mt-2"
            value={saved.name}
            maxLength={40}
            autoComplete="given-name"
            onChange={(e) => save({ name: e.target.value })}
          />
        </label>
        <p className="mt-4 text-xs text-ink-faint">
          {t('The staff confirm your order first. You pay after your meal, not now.')}
        </p>
      </Sheet>
    </main>
  );
}

const Row = ({ label, value, strong }: { label: string; value: number; strong?: boolean }) => (
  <div className={cn('flex justify-between', strong && 'text-[15px] font-semibold text-ink')}>
    <dt>{label}</dt>
    <dd>{formatMoney(value)}</dd>
  </div>
);

function Stepper({
  name,
  quantity,
  onChange,
}: {
  name: string;
  quantity: number;
  onChange: (by: 1 | -1) => void;
}) {
  return (
    <div className="flex h-10 shrink-0 items-center rounded-lg border border-line bg-card">
      <button
        onClick={() => onChange(-1)}
        className="grid size-10 place-items-center"
        aria-label={t('One less {0}', name)}
      >
        <Minus className="size-4" />
      </button>
      <span className="tabular w-6 text-center text-sm font-medium">{quantity}</span>
      <button
        onClick={() => onChange(1)}
        className="grid size-10 place-items-center"
        aria-label={t('One more {0}', name)}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

const CALLS: Record<
  TableCallKind,
  { icon: typeof Bell; ask: string; rings: string; seen: string }
> = {
  WAITER: {
    icon: Bell,
    ask: 'Call waiter',
    rings: 'Calling…',
    seen: 'Someone is coming',
  },
  BILL: {
    icon: ReceiptText,
    ask: 'Ask for the bill',
    rings: 'Asking…',
    seen: 'Bill is coming',
  },
};

/** Calling the staff, and the bill once it is printed. */
function Visit({ code, guestId, ordered }: { code: string; guestId: string; ordered: boolean }) {
  const queryClient = useQueryClient();
  const path = encodeURIComponent(code);
  const key = ['qr-visit', code];
  const keep = (visit: QrVisit) => queryClient.setQueryData(key, visit);

  const { data } = useQuery({
    queryKey: key,
    queryFn: () => call<QrVisit>(`${path}/visit?guestId=${guestId}`),
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => {
      const visit = query.state.data;
      if (!visit) return false;
      if (Object.keys(visit.calls).length) return 6_000;
      if (visit.bill && !visit.bill.paid) return 10_000;
      return ordered ? 30_000 : false;
    },
  });

  const ring = useMutation({
    mutationFn: (kind: TableCallKind) => call<QrVisit>(`${path}/calls`, { guestId, kind }),
    onSuccess: keep,
    onError: (err) => toast.error(err.message),
  });

  const bill = data?.bill;
  return (
    <>
      <div className="mt-4 flex gap-2">
        {(bill?.paid ? (['WAITER'] as const) : (['WAITER', 'BILL'] as const)).map((kind) => {
          const { icon: Icon, ask, rings, seen } = CALLS[kind];
          const state = data?.calls[kind];
          return (
            <Button
              key={kind}
              variant="secondary"
              className="h-12 min-w-0 flex-1 px-3"
              disabled={state === 'WAITING' || (ring.isPending && ring.variables === kind)}
              onClick={() => ring.mutate(kind)}
            >
              <Icon
                className={cn(
                  'size-4 shrink-0',
                  state === 'WAITING' && 'animate-pulse',
                  state === 'SEEN' && 'text-veg',
                )}
              />
              <span aria-live="polite">
                {t(state === 'WAITING' ? rings : state === 'SEEN' ? seen : ask)}
              </span>
            </Button>
          );
        })}
      </div>

      {bill && (
        <section
          aria-label={t('Your bill')}
          className="mt-4 rounded-2xl border border-line bg-card p-4"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">
              {bill.paid ? t('Paid. Thank you!') : t('Your bill')}
            </h2>
            <span className="text-xs text-ink-faint">{bill.number}</span>
          </div>
          <ul className="tabular mt-3 space-y-1 text-[13px] text-ink-soft">
            {bill.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span>
                  {l.quantity} × {l.name}
                  {l.variantName && ` (${l.variantName})`}
                </span>
                <span className="shrink-0">{formatMoney(l.total)}</span>
              </li>
            ))}
          </ul>
          <dl className="tabular mt-3 space-y-1 border-t border-line pt-3 text-[13px] text-ink-soft">
            <Row label={t('Items')} value={bill.subtotal} />
            {bill.discount > 0 && <Row label={t('Discount')} value={-bill.discount} />}
            {bill.serviceCharge > 0 && (
              <Row label={t('Service charge')} value={bill.serviceCharge} />
            )}
            {bill.tax > 0 && <Row label="GST" value={bill.tax} />}
            {bill.roundOff !== 0 && <Row label={t('Round off')} value={bill.roundOff} />}
            <Row label={t('Total')} value={bill.total} strong />
          </dl>
          {bill.paid ? (
            <p className="mt-3 flex items-center gap-2 text-[13px] text-veg">
              <CheckCircle2 className="size-4" /> {t('Payment received')}
            </p>
          ) : (
            <p className="mt-3 text-[13px] text-ink-soft">
              {t('Please pay the staff or at the counter.')}
            </p>
          )}
        </section>
      )}
    </>
  );
}

const finished = (o: QrOrderState) =>
  o.closed ||
  o.status === 'REJECTED' ||
  o.status === 'EXPIRED' ||
  (o.status === 'ACCEPTED' &&
    o.lines.every((l) => l.status === 'SERVED' || l.status === 'CANCELLED'));

const LINE_STATUS: Partial<Record<QrOrderState['lines'][number]['status'], string>> = {
  SENT: 'In the kitchen',
  PREPARING: 'Cooking',
  READY: 'Ready',
  SERVED: 'Served',
  CANCELLED: 'Cancelled',
};

function SentOrders({ code, sent }: { code: string; sent: Saved['sent'] }) {
  const ids = sent
    .slice(0, 10)
    .map((s) => s.id)
    .join();
  const { data } = useQuery({
    queryKey: ['qr-sent', code, ids],
    queryFn: () => call<QrOrderState[]>(`${encodeURIComponent(code)}/orders?ids=${ids}`),
    enabled: Boolean(ids),
    placeholderData: (previous) => previous,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) => {
      const orders = query.state.data;
      if (!orders) return 6_000;
      if (orders.every(finished)) return false;
      return orders.some((o) => o.status === 'PENDING') ? 5_000 : 20_000;
    },
  });
  const orders = (data ?? []).filter((o) => !o.closed);
  if (!orders.length) return null;

  return (
    <div className="mt-4 space-y-3" aria-live="polite">
      {orders.map((o) => {
        const view = {
          PENDING: { icon: Clock, title: t('Waiting for the staff to confirm') },
          ACCEPTED: { icon: ChefHat, title: t('Order confirmed') },
          REJECTED: { icon: XCircle, title: t('The restaurant could not take this order') },
          EXPIRED: { icon: XCircle, title: t('Nobody answered. Please call the staff.') },
        }[o.status];
        const served = o.status === 'ACCEPTED' && finished(o);
        const Icon = served ? CheckCircle2 : view.icon;
        return (
          <section key={o.id} className="rounded-2xl border border-line bg-card p-4">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <Icon
                className={cn(
                  'size-5 shrink-0',
                  o.status === 'PENDING' && 'animate-pulse text-egg',
                  o.status === 'ACCEPTED' && 'text-veg',
                  (o.status === 'REJECTED' || o.status === 'EXPIRED') && 'text-danger',
                )}
              />
              {served ? t('Served. Enjoy your meal!') : view.title}
            </p>
            {o.reason && <p className="mt-1 text-[13px] text-ink-soft">{o.reason}</p>}
            <ul className="mt-2 space-y-1 text-[13px] text-ink-soft">
              {o.lines.map((l, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>
                    {l.quantity} × {l.name}
                    {l.variantName && ` (${l.variantName})`}
                  </span>
                  <span className="shrink-0 text-ink-faint">
                    {o.status === 'ACCEPTED' && t(LINE_STATUS[l.status] ?? '')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** The cart and sent orders survive a reload or a locked phone. */
function useSaved(code: string) {
  const key = `qr:${code}`;
  const [state, setState] = useState<Saved>(() => {
    const empty: Saved = { guestId: newId(), name: '', cart: [], sent: [] };
    try {
      const old = JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null;
      if (!old) return empty;
      return {
        ...empty,
        ...old,
        sent: old.sent.filter((s) => Date.now() - s.at < KEEP_SENT),
      };
    } catch {
      return empty;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(state));
    } catch {}
  }, [key, state]);
  return [state, (change: Partial<Saved>) => setState((s) => ({ ...s, ...change }))] as const;
}
