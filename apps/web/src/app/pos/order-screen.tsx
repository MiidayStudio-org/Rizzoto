/*
 * YEH FILE KYA KARTI HAI: Order ki poori screen: menu, dishes, KOT, bill, discount, cancel aur
 *   payment.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - OrderScreen: ek order ki screen
 * - setDrafts: bina bheji dishes badalta hai
 * - run: kaam chalata hai aur galti ho to message dikhata hai
 * - printKots: KOT print karta hai (setting chalu ho to)
 * - printCancelled: kitchen ke liye cancel parchi print karta hai
 * - station: dish ka kitchen station deta hai
 * - printBillOf: bill print karta hai; dobara ho to DUPLICATE likhta hai aur record rakhta hai
 * - setServiceCharge: service charge hatata hai; bill chhap chuka ho to naya print karta hai
 * - sendKot: dishes kitchen bhejta hai, phir KOT print karta hai
 * - printBill: bill banakar print karta hai
 * - openPayment: dishes save karke payment popup kholta hai
 * - patch: table, guest ya note badalta hai
 * - addDraft: chuni dish ko order mein jodta hai; wahi dish ho to quantity badhata hai
 * - onPick: dish par tap hone par options kholta hai ya seedha jodta hai
 * - leave: bina bheji dishes hon to jaane se pehle puchhta hai
 * - statusOf: dish ka haal batata hai, jaise Saving ya Sending
 * - Line: order ki ek dish ki line
 * - Row: total ki ek line
 * - IconButton: chhota icon wala button
 * - MenuItem: menu (teen dot) ka ek option
 */

'use client';

import { formatMoney, ORDER_TYPES } from '@pos/shared';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  ArrowLeft,
  ChefHat,
  MessageSquareText,
  Minus,
  MoreHorizontal,
  Percent,
  Plus,
  Printer,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { FoodMark } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { newId } from '@/lib/id';
import { t } from '@/lib/lang';
import type { Kot, Order, OrderItem, PosItem, PosMenu } from '@/lib/pos-types';
import { billHtml, byStation, cancelHtml, printHtml, printKot } from '@/lib/print';
import { useSession } from '@/lib/session';
import { JoinDialog, SendBillDialog, SplitDialog } from './bill-dialogs';
import { CustomerDialog, DiscountDialog, MoveTableDialog, ReasonDialog } from './dialogs';
import { ChargeRoomSheet } from '@/components/pms/charge-room-sheet';
import { api } from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { isLocalMode } from '@/offline/state';
import { ItemPicker, KitchenNote, type Pick } from './item-picker';
import { MenuPanel } from './menu-panel';
import { PayDialog } from './pay-dialog';
import {
  type Draft,
  draftUnit,
  previewBill,
  useActiveOrders,
  useBillHeader,
  useOrder,
} from './use-pos';
import { orderLabel, reportFailure, useInstantActions } from './instant';
import { getDrafts, setDrafts as storeDrafts } from './lane';

type Panel =
  | 'pay'
  | 'discount'
  | 'guest'
  | 'move'
  | 'void'
  | 'reopen'
  | 'leave'
  | 'room'
  | 'split'
  | 'join'
  | 'send'
  | null;

export function OrderScreen({
  orderId,
  menu,
  onOpen,
  onClose,
}: {
  orderId: string;
  menu: PosMenu;
  /** go to another order, such as one just split off */
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { can } = useSession();
  const queryClient = useQueryClient();
  const { order, saved, notCreated } = useOrder(orderId);
  const active = useActiveOrders();
  const actions = useInstantActions(menu);
  const header = useBillHeader();

  // useOrder re-renders on every change to these; a line the server saved even
  // though its answer got lost is on the order already
  const allDrafts = getDrafts(orderId);
  const drafts = useMemo(
    () => allDrafts.filter((d) => !order?.items.some((i) => i.id === d.key)),
    [allDrafts, order],
  );
  const setDrafts = (next: Draft[] | ((list: Draft[]) => Draft[])) => storeDrafts(orderId, next);
  const [picking, setPicking] = useState<PosItem | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [cancelling, setCancelling] = useState<OrderItem | null>(null);
  const [noting, setNoting] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<'menu' | 'ticket'>('menu');
  const [more, setMore] = useState(false);
  const [people, setPeople] = useState(1);
  /** number of a bill made only to send on WhatsApp: its first print is not a copy */
  const [unprinted, setUnprinted] = useState<string | null>(null);

  const bill = useMemo(
    () => (order ? previewBill(order, drafts, menu) : null),
    [order, drafts, menu],
  );

  // the server refused to open it, e.g. someone else just took the table
  useEffect(() => {
    if (notCreated) onClose();
  }, [notCreated]);

  if (!order || !bill) {
    return (
      <div className="grid h-full place-items-center text-ink-faint">
        <Spinner />
      </div>
    );
  }

  const editable = order.status === 'OPEN';
  const closed = order.status === 'PAID' || order.status === 'CHARGED' || order.status === 'VOID';
  const pending = order.items.filter((i) => i.status === 'PENDING');
  const printedBefore = Boolean(order.invoice) && order.invoice!.invoiceNo !== unprinted;
  const hasUnsent = drafts.length > 0 || pending.length > 0;
  const lineCount =
    drafts.reduce((s, d) => s + d.quantity, 0) +
    order.items.filter((i) => i.status !== 'CANCELLED').length;

  // ---- actions -------------------------------------------------------------

  async function run<T>(label: string, task: () => Promise<T>) {
    setBusy(label);
    try {
      return await task();
    } catch (err) {
      toast.error(errorMessage(err));
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  const printKots = (kots: Kot[]) => {
    if (menu.outlet.settings.printKot) kots.forEach(printKot);
  };

  /** Tells the kitchen to stop, on paper too. */
  const printCancelled = (items: OrderItem[], reason: string) => {
    if (!menu.outlet.settings.printKot) return;
    const station = (i: OrderItem) =>
      menu.items.find((dish) => dish.id === i.menuItemId)?.station?.name;
    for (const [name, list] of byStation(items, station))
      printHtml(cancelHtml(order, list, reason), 'kot', name);
  };

  /** Any print after the first says so on the paper and goes on record. */
  const printBillOf = (bill: Order, again: boolean) => {
    printHtml(
      billHtml(bill, {
        ...header,
        footer: menu.outlet.settings.billFooter,
        copy: again,
      }),
    );
    setUnprinted(null);
    if (again) actions.logReprint(bill);
  };

  // Staff can move on to the next table at once. The ticket prints, and the
  // message appears, only when the kitchen really has it.
  const sendKot = () => {
    const label = orderLabel(order);
    actions.sendKot(order, drafts).then(
      (kots) => {
        printKots(kots);
        const sent =
          kots.length > 1 ? t('{0} KOTs sent', kots.length) : t('KOT #{0} sent', kots[0].kotNo);
        toast.success(order.table ? `${label} · ${sent}` : sent);
      },
      (err) => reportFailure(t('{0}: KOT not sent', label), err),
    );
  };

  const printBill = () =>
    run('bill', async () => {
      const { order: billed, kots } = await actions.bill(order, drafts);
      printKots(kots);
      printBillOf(billed, printedBefore);
    });

  /** For sending on WhatsApp: the same bill, without paper. */
  const makeBill = async () => {
    const done = await run('bill', async () => {
      const { order: billed, kots } = await actions.bill(order, drafts);
      printKots(kots);
      setUnprinted(billed.invoice?.invoiceNo ?? null);
      return true;
    });
    return done ?? false;
  };

  // A printed bill is replaced by a new one, which has to reach the guest.
  const setServiceCharge = (removed: boolean) =>
    run('service', async () => {
      const reprint = order.status === 'BILLED';
      const { order: next } = await actions.setServiceCharge(order, removed);
      if (reprint) printBillOf(next, false);
      toast.success(removed ? t('Service charge removed') : t('Service charge added back'));
    });

  const openPayment = (shares = 1) => {
    actions.saveLines(order, drafts);
    setPeople(shares);
    setPanel('pay');
  };

  const patch = (body: Parameters<typeof actions.update>[1]) => {
    actions.update(order, body);
    setPanel(null);
  };

  function addDraft(item: PosItem, pick: Pick) {
    setPicking(null);
    setDrafts((list) => {
      const same = list.find(
        (d) =>
          d.item.id === item.id &&
          d.variantId === pick.variantId &&
          d.optionIds.join() === pick.optionIds.join() &&
          !d.notes &&
          !pick.notes,
      );
      if (same)
        return list.map((d) => (d === same ? { ...d, quantity: d.quantity + pick.quantity } : d));
      return [...list, { key: newId(), item, ...pick }];
    });
  }

  function onPick(item: PosItem) {
    if (!editable) return toast.error(t('Reopen the bill to add items'));
    if (item.hasVariants || item.modifierGroups.length) return setPicking(item);
    addDraft(item, { optionIds: [], quantity: 1 });
  }

  function leave() {
    if (drafts.length) return setPanel('leave');
    onClose();
  }

  const statusOf = (item: OrderItem) => {
    const before = saved?.items.find((i) => i.id === item.id)?.status;
    if (item.status === 'SENT' && (!before || before === 'PENDING')) return 'SENDING';
    return before ? item.status : 'SAVING';
  };

  const busyTables = new Set((active.data ?? []).map((o) => o.tableId).filter(Boolean) as string[]);

  // ---- render ----------------------------------------------------------------

  const ticket = (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">
            {order.table ? t('Table {0}', order.table.name) : t(ORDER_TYPES[order.type])}
            <span className="ml-2 text-[13px] font-normal text-ink-faint">#{order.orderNo}</span>
          </p>
          <button
            onClick={() => !closed && setPanel('guest')}
            className="mt-0.5 flex max-w-full items-center gap-1 truncate text-xs text-ink-soft hover:text-ink"
          >
            <UserRound className="size-3 shrink-0" />
            {order.customerName || order.customerPhone || t('Add guest')}
            {order.covers ? t(' · {0} guests', order.covers) : ''}
          </button>
        </div>
        <div className="relative flex gap-1">
          {can('bill.discount') && editable && (
            <IconButton
              label={t('Discount')}
              onClick={() => setPanel('discount')}
              active={Boolean(order.discount)}
            >
              <Percent className="size-4" />
            </IconButton>
          )}
          <IconButton label={t('More')} onClick={() => setMore(!more)}>
            <MoreHorizontal className="size-4" />
          </IconButton>
          <AnimatePresence>
            {more && (
              <m.div
                className="absolute top-full right-0 z-30 mt-1 w-48 rounded-xl border border-line bg-card p-1 shadow-lg shadow-black/[0.06]"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.12 }}
                onClick={() => setMore(false)}
              >
                {order.type === 'DINE_IN' && !closed && (
                  <MenuItem onClick={() => setPanel('move')}>{t('Move table')}</MenuItem>
                )}
                {!closed && (
                  <MenuItem onClick={() => setPanel('guest')}>{t('Guest & notes')}</MenuItem>
                )}
                {!closed && can('bill.settle') && lineCount > 0 && (
                  <MenuItem onClick={() => setPanel('split')}>{t('Split bill')}</MenuItem>
                )}
                {editable && can('order.take') && (
                  <MenuItem onClick={() => setPanel('join')}>{t('Join another table')}</MenuItem>
                )}
                {order.type === 'DINE_IN' &&
                  !closed &&
                  can('bill.settle') &&
                  Number(order.paidTotal) === 0 &&
                  menu.outlet.settings.serviceChargePercent > 0 && (
                    <MenuItem onClick={() => setServiceCharge(!order.serviceChargeWaived)}>
                      {order.serviceChargeWaived
                        ? t('Add service charge')
                        : t('Remove service charge')}
                    </MenuItem>
                  )}
                {order.invoice && can('bill.settle') && (
                  <MenuItem onClick={() => setPanel('send')}>{t('Send on WhatsApp')}</MenuItem>
                )}
                {order.status === 'BILLED' &&
                  Number(order.paidTotal) === 0 &&
                  can('bill.settle') &&
                  can('hotel.billing') &&
                  can('hotel.view') && (
                    <MenuItem
                      onClick={() => {
                        if (isLocalMode())
                          return toast.error(
                            'Charging a room requires an internet connection and completed sync',
                          );
                        setPanel('room');
                      }}
                    >
                      {t('Charge to room')}
                    </MenuItem>
                  )}
                <MenuItem onClick={() => printBillOf(order, printedBefore)}>
                  {order.invoice ? t('Reprint bill') : t('Print estimate')}
                </MenuItem>
                {order.status === 'BILLED' && can('bill.void') && Number(order.paidTotal) === 0 && (
                  <MenuItem onClick={() => setPanel('reopen')}>{t('Reopen bill')}</MenuItem>
                )}
                {order.status !== 'VOID' &&
                  order.status !== 'CHARGED' &&
                  (can('bill.void') || order.items.every((i) => i.status === 'PENDING')) && (
                    <MenuItem danger onClick={() => setPanel('void')}>
                      {order.items.length ? t('Void order') : t('Cancel order')}
                    </MenuItem>
                  )}
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {order.items.length === 0 && drafts.length === 0 && (
          <p className="px-6 py-16 text-center text-[13px] text-ink-faint">
            {t('Tap items on the menu to add them')}
          </p>
        )}
        <ul>
          {order.items.map((item) => (
            <Line
              key={item.id}
              name={item.itemName}
              variant={item.variantName}
              foodType={item.foodType}
              modifiers={item.modifiers.map((x) => x.name)}
              notes={item.notes}
              quantity={Number(item.quantity)}
              amount={
                (Number(item.unitPrice) + Number(item.modifiersTotal)) * Number(item.quantity)
              }
              status={statusOf(item)}
              editable={editable && item.status === 'PENDING'}
              onQty={(q) => actions.setQuantity(order, item, q)}
              onCancel={
                editable &&
                !['PENDING', 'CANCELLED'].includes(item.status) &&
                statusOf(item) !== 'SENDING' &&
                can('order.cancel_item')
                  ? () => setCancelling(item)
                  : undefined
              }
            />
          ))}
          <AnimatePresence initial={false}>
            {drafts.map((d) => (
              <m.div
                key={d.key}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
              >
                <Line
                  name={d.item.name}
                  variant={d.item.variants.find((v) => v.id === d.variantId)?.name ?? null}
                  foodType={d.item.foodType}
                  modifiers={d.item.modifierGroups
                    .flatMap((g) => g.options)
                    .filter((o) => d.optionIds.includes(o.id))
                    .map((o) => o.name)}
                  notes={d.notes ?? null}
                  quantity={d.quantity}
                  amount={draftUnit(d, order.type) * d.quantity}
                  status="NEW"
                  editable
                  onNote={() => setNoting(d)}
                  onQty={(q) =>
                    setDrafts((list) =>
                      q <= 0
                        ? list.filter((x) => x.key !== d.key)
                        : list.map((x) => (x.key === d.key ? { ...x, quantity: q } : x)),
                    )
                  }
                />
              </m.div>
            ))}
          </AnimatePresence>
        </ul>
      </div>

      <div className="border-t border-line px-4 py-3">
        <dl className="tabular space-y-1 text-[13px] text-ink-soft">
          <Row label={t('Subtotal')} value={bill.subtotal} />
          {bill.discount > 0 && (
            <Row
              label={t(
                'Discount{0}',
                order.discount?.type === 'PERCENT' ? ` ${Number(order.discount.value)}%` : '',
              )}
              value={-bill.discount}
            />
          )}
          {bill.serviceCharge > 0 && <Row label={t('Service charge')} value={bill.serviceCharge} />}
          {bill.tax > 0 && (
            <Row
              label={menu.outlet.priceIncludesTax ? t('GST (included)') : 'GST'}
              value={bill.tax}
            />
          )}
          {bill.roundOff !== 0 && <Row label={t('Round off')} value={bill.roundOff} />}
        </dl>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-sm font-medium">{t('Total')}</span>
          <span className="tabular text-2xl font-semibold tracking-tight">
            {formatMoney(bill.total)}
          </span>
        </div>
        {Number(order.paidTotal) > 0 && !closed && (
          <p className="tabular mt-1 text-right text-xs text-ink-faint">
            {formatMoney(order.paidTotal)} {t('paid')}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 border-t border-line p-3">
        {closed ? (
          <>
            <Button variant="secondary" size="lg" onClick={() => printBillOf(order, printedBefore)}>
              <Printer className="size-4" /> {t('Print')}
            </Button>
            <Button size="lg" onClick={onClose}>
              {t('Done')}
            </Button>
          </>
        ) : (
          <>
            {can('order.take') && (
              <Button
                variant="secondary"
                size="lg"
                className={cn(!can('bill.settle') && 'col-span-2')}
                disabled={!hasUnsent || !editable || busy !== null}
                onClick={sendKot}
              >
                <ChefHat className="size-4" /> {t('Send KOT')}
              </Button>
            )}
            {can('bill.settle') && (
              <Button
                variant="secondary"
                size="lg"
                className={cn(!can('order.take') && 'col-span-2')}
                disabled={lineCount === 0 || (busy !== null && busy !== 'bill')}
                loading={busy === 'bill'}
                onClick={printBill}
              >
                <Printer className="size-4" />{' '}
                {order.status === 'BILLED' ? t('Reprint') : t('Bill')}
              </Button>
            )}
            {can('bill.settle') && (
              <Button
                size="lg"
                className="col-span-2"
                disabled={lineCount === 0 || busy !== null}
                onClick={() => openPayment()}
              >
                {t('Pay')} {formatMoney(Math.max(bill.total - Number(order.paidTotal), 0))}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex h-full flex-col">
      {panel === 'room' && (
        <ChargeRoomSheet
          outletId={order.outletId}
          onClose={() => setPanel(null)}
          onCharge={async (reservationId) => {
            const charged = await run('room', () =>
              actions.whenSaved(order, () =>
                api<Order>(`/orders/${order.id}/charge-room`, {
                  method: 'POST',
                  body: { reservationId },
                }),
              ),
            );
            if (charged) {
              queryClient.setQueryData(['order', order.id], charged);
              await queryClient.invalidateQueries({ queryKey: ['orders-active'] });
              setPanel(null);
              toast.success('Bill transferred to guest account');
              onClose();
            }
          }}
        />
      )}
      <div className="flex items-center gap-2 border-b border-line bg-paper px-3 py-2 md:hidden">
        <button
          onClick={leave}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium hover:bg-ink/[0.04]"
        >
          <ArrowLeft className="size-4" /> {t('Tables')}
        </button>
        <div className="ml-auto flex rounded-[10px] bg-ink/[0.045] p-[3px] text-[13px]">
          <button
            onClick={() => setView('menu')}
            className={cn('h-8 rounded-[8px] px-3', view === 'menu' && 'bg-card shadow-sm')}
          >
            {t('Menu')}
          </button>
          <button
            onClick={() => setView('ticket')}
            className={cn('h-8 rounded-[8px] px-3', view === 'ticket' && 'bg-card shadow-sm')}
          >
            {t('Order')}{' '}
            {lineCount > 0 && <span className="tabular ml-1 text-ink-faint">{lineCount}</span>}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          className={cn('min-w-0 flex-1 flex-col', view === 'menu' ? 'flex' : 'hidden', 'md:flex')}
        >
          <div className="hidden items-center gap-2 border-b border-line px-3 py-2 md:flex">
            <Button variant="ghost" size="sm" onClick={leave}>
              <ArrowLeft className="size-4" /> {t('Tables')}
            </Button>
          </div>
          {editable ? (
            <>
              <div className="min-h-0 flex-1">
                <MenuPanel menu={menu} orderType={order.type} onPick={onPick} />
              </div>
              {lineCount > 0 && bill && (
                <div className="border-t border-line bg-paper p-3 md:hidden">
                  <Button className="w-full justify-between" onClick={() => setView('ticket')}>
                    <span>
                      {t('View order')} <span className="tabular opacity-60">· {lineCount}</span>
                    </span>
                    <span className="tabular">{formatMoney(bill.total)}</span>
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="grid flex-1 place-items-center px-8 text-center text-sm text-ink-soft">
              {order.status === 'BILLED'
                ? t('Bill printed. Take payment, or reopen the bill to change items.')
                : order.status === 'PAID'
                  ? t(
                      'Paid. {0}',
                      order.payments
                        .map((p) => `${p.method.toLowerCase()} ${formatMoney(p.amount)}`)
                        .join(', '),
                    )
                  : `Voided${order.voidReason ? `: ${order.voidReason}` : ''}`}
            </div>
          )}
        </div>
        <div
          className={cn(
            'w-full shrink-0 border-l border-line md:block md:w-[360px] xl:w-[400px]',
            view === 'ticket' ? 'block' : 'hidden',
          )}
        >
          {ticket}
        </div>
      </div>

      <ItemPicker
        item={picking}
        orderType={order.type}
        onClose={() => setPicking(null)}
        onAdd={addDraft}
      />

      <KitchenNote
        name={noting?.item.name ?? ''}
        value={noting?.notes ?? ''}
        open={noting !== null}
        onClose={() => setNoting(null)}
        onSave={(notes) => {
          setDrafts((list) => list.map((d) => (d.key === noting?.key ? { ...d, notes } : d)));
          setNoting(null);
        }}
      />

      <PayDialog
        order={order}
        total={bill.total}
        people={people}
        business={header.businessName}
        open={panel === 'pay'}
        onClose={() => setPanel(null)}
        onBill={makeBill}
        onPay={(payments, due) => actions.pay(order, drafts, payments, due, printKots)}
        onPaid={(paid, change, print) => {
          setPanel(null);
          if (print) printBillOf(paid, printedBefore);
          toast.success(
            change > 0 ? t('Paid. Return {0} change.', formatMoney(change)) : t('Paid'),
          );
          if (paid.status === 'PAID') onClose();
        }}
      />

      <SplitDialog
        open={panel === 'split'}
        busy={busy === 'split'}
        byDish={editable}
        due={Math.max(bill.total - Number(order.paidTotal), 0)}
        lines={[
          ...order.items
            .filter((i) => i.status !== 'CANCELLED')
            .map((i) => ({ ...i, quantity: Number(i.quantity) })),
          ...drafts.map((d) => ({
            id: d.key,
            itemName: d.item.name,
            variantName: d.item.variants.find((v) => v.id === d.variantId)?.name ?? null,
            quantity: d.quantity,
          })),
        ]}
        onClose={() => setPanel(null)}
        onEqual={openPayment}
        onSplit={(items) =>
          run('split', async () => {
            const made = await actions.split(order, drafts, items);
            toast.success(t('New bill: order #{0}', made.orderNo));
            setPanel(null);
            onOpen(made.id);
          })
        }
      />

      <JoinDialog
        open={panel === 'join'}
        busy={busy === 'join'}
        orders={(active.data ?? []).filter((o) => o.id !== order.id && o.status === 'OPEN')}
        onClose={() => setPanel(null)}
        onJoin={(from) =>
          run('join', async () => {
            if (getDrafts(from.id).length)
              throw new Error(
                t('{0} has dishes not sent yet. Send its KOT first.', orderLabel(from)),
              );
            await actions.merge(order, drafts, from);
            toast.success(t('{0} is on this bill now', orderLabel(from)));
            setPanel(null);
          })
        }
      />

      <SendBillDialog
        order={order}
        business={header.businessName}
        open={panel === 'send'}
        onClose={() => setPanel(null)}
      />

      <DiscountDialog
        order={order}
        open={panel === 'discount'}
        busy={false}
        onClose={() => setPanel(null)}
        canExceed={can('bill.void')}
        subtotal={bill.subtotal}
        settings={menu.outlet.settings}
        onSave={(body) => {
          // a fixed amount is checked against what is on the order
          actions.saveLines(order, drafts);
          actions.setDiscount(order, body);
          setPanel(null);
        }}
        onRemove={() => {
          actions.setDiscount(order, null);
          setPanel(null);
        }}
      />

      <CustomerDialog
        order={order}
        open={panel === 'guest'}
        busy={false}
        onClose={() => setPanel(null)}
        onSave={patch}
      />

      <MoveTableDialog
        open={panel === 'move'}
        menu={menu}
        busyTables={busyTables}
        current={order.tableId}
        onClose={() => setPanel(null)}
        onMove={(tableId) => patch({ tableId })}
      />

      <ReasonDialog
        open={panel === 'void'}
        title={order.items.length ? t('Void order #{0}?', order.orderNo) : t('Cancel this order?')}
        body={
          order.status === 'PAID'
            ? 'Payments will be marked refunded and stock put back.'
            : Number(order.paidTotal) > 0
              ? `Give back the ${formatMoney(order.paidTotal)} already paid. It will be marked refunded.`
              : undefined
        }
        confirm={order.items.length ? 'Void' : t('Cancel order')}
        busy={busy === 'void'}
        onClose={() => setPanel(null)}
        onConfirm={(reason) =>
          run('void', async () => {
            await actions.voidOrder(order, reason);
            if (!closed)
              printCancelled(
                order.items.filter((i) => ['SENT', 'PREPARING', 'READY'].includes(i.status)),
                reason,
              );
            setDrafts([]);
            setPanel(null);
            onClose();
          })
        }
      />

      <ReasonDialog
        open={panel === 'reopen'}
        title={t('Reopen this bill?')}
        body={t(
          'Invoice {0} will be cancelled and a new number issued when you bill again.',
          order.invoice?.invoiceNo ?? '',
        )}
        confirm={t('Reopen')}
        busy={busy === 'reopen'}
        onClose={() => setPanel(null)}
        onConfirm={(reason) =>
          run('reopen', async () => {
            await actions.reopen(order, reason);
            setPanel(null);
          })
        }
      />

      <ReasonDialog
        open={cancelling !== null}
        title={t('Cancel {0}?', cancelling?.itemName ?? '')}
        body={t('It has already gone to the kitchen.')}
        confirm={t('Cancel item')}
        busy={busy === 'cancel'}
        onClose={() => setCancelling(null)}
        onConfirm={(reason) =>
          run('cancel', async () => {
            await actions.cancelSent(order, cancelling!, reason);
            printCancelled([cancelling!], reason);
            setCancelling(null);
          })
        }
      />

      <Dialog
        open={panel === 'leave'}
        onClose={() => setPanel(null)}
        title={t('Items not sent yet')}
        actions={
          <>
            <Button
              variant="danger"
              onClick={() => {
                setDrafts([]);
                setPanel(null);
                onClose();
              }}
            >
              {t('Discard')}
            </Button>
            <Button
              onClick={() => {
                setPanel(null);
                sendKot();
                onClose();
              }}
            >
              {t('Send KOT')}
            </Button>
          </>
        }
      >
        {drafts.length} {t('new')} {drafts.length === 1 ? t('item hasn’t') : t('items haven’t')}{' '}
        {t('gone to the kitchen.')}
      </Dialog>
    </div>
  );
}

function Line({
  name,
  variant,
  foodType,
  modifiers,
  notes,
  quantity,
  amount,
  status,
  editable,
  onQty,
  onCancel,
  onNote,
}: {
  name: string;
  variant: string | null;
  foodType: OrderItem['foodType'];
  modifiers: string[];
  notes: string | null;
  quantity: number;
  amount: number;
  status: OrderItem['status'] | 'NEW' | 'SAVING' | 'SENDING';
  editable: boolean;
  onQty: (q: number) => void;
  onCancel?: () => void;
  onNote?: () => void;
}) {
  const cancelled = status === 'CANCELLED';
  const label: Record<string, string> = {
    NEW: t('New'),
    SAVING: t('Saving…'),
    PENDING: t('Saved'),
    SENDING: t('Sending…'),
    SENT: t('Sent'),
    PREPARING: t('Cooking'),
    READY: t('Ready'),
    SERVED: t('Served'),
    CANCELLED: t('Cancelled'),
  };

  return (
    <li className="flex gap-3 border-b border-line/70 px-4 py-2.5 last:border-0">
      <FoodMark type={foodType} className="mt-1 size-3" />
      <div className="min-w-0 flex-1">
        <p className={cn('text-[13px] leading-snug', cancelled && 'text-ink-faint line-through')}>
          {name}
          {variant && <span className="text-ink-faint"> · {variant}</span>}
        </p>
        {(modifiers.length > 0 || notes) && (
          <p className="truncate text-xs text-ink-faint">
            {[modifiers.length ? `+ ${modifiers.join(', ')}` : '', notes ?? '']
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
        <div className="mt-1 flex items-center gap-2">
          {editable ? (
            <div className="flex items-center rounded-lg border border-line">
              <button
                onClick={() => onQty(quantity - 1)}
                className="grid size-7 place-items-center text-ink-soft hover:text-ink"
                aria-label={t('Less')}
              >
                {quantity === 1 ? <Trash2 className="size-3.5" /> : <Minus className="size-3.5" />}
              </button>
              <span className="tabular w-6 text-center text-xs font-medium">{quantity}</span>
              <button
                onClick={() => onQty(quantity + 1)}
                className="grid size-7 place-items-center text-ink-soft hover:text-ink"
                aria-label={t('More')}
              >
                <Plus className="size-3.5" />
              </button>
            </div>
          ) : (
            <span className="tabular text-xs text-ink-soft">× {quantity}</span>
          )}
          <span
            className={cn(
              'rounded px-1.5 py-0.5 text-[10px] font-medium',
              status === 'NEW'
                ? 'bg-ink text-on-ink'
                : status === 'READY'
                  ? 'bg-veg/10 text-veg'
                  : 'bg-ink/[0.05] text-ink-faint',
            )}
          >
            {label[status]}
          </span>
          {onNote && (
            <button
              onClick={onNote}
              className="-my-1 ml-auto inline-flex h-9 items-center gap-1 rounded-lg px-2 text-xs text-ink-soft hover:bg-ink/[0.04] hover:text-ink"
              aria-label={t('Kitchen note')}
            >
              <MessageSquareText className="size-3.5" /> {t('Note')}
            </button>
          )}
          {onCancel && (
            <button
              onClick={onCancel}
              className="-my-1 ml-auto grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-danger/[0.06] hover:text-danger"
              aria-label={t('Cancel item')}
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>
      <span className={cn('tabular text-[13px]', cancelled && 'text-ink-faint line-through')}>
        {formatMoney(amount)}
      </span>
    </li>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between">
      <dt>{label}</dt>
      <dd>{value < 0 ? `−${formatMoney(-value)}` : formatMoney(value)}</dd>
    </div>
  );
}

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        'grid size-9 place-items-center rounded-lg transition-colors',
        active ? 'bg-ink text-on-ink' : 'text-ink-soft hover:bg-ink/[0.04] hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function MenuItem({
  onClick,
  danger,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'block w-full rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-paper',
        danger && 'text-danger',
      )}
    >
      {children}
    </button>
  );
}
