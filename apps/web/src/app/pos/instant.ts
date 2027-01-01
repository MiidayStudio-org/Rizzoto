/*
 * YEH FILE KYA KARTI HAI: POS ko tez banata hai: badlav turant screen par dikhta hai aur server par
 *   peeche se save hota hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - reportFirst: sirf pehli asli galti dikhata hai, uske baad ruke kaamon ki nahi
 * - orderLabel: order ka naam deta hai, jaise "Table T1"
 * - reportFailure: galti ka message dikhata hai jo band karne tak rehta hai
 * - useInstantActions: screens ke liye turant chalne wale kaam deta hai
 * - saved: order ki server par save hui copy deta hai
 * - saveLines: dishes ko save hone ke liye line mein bhejta hai
 * - after: pehle dishes save karta hai, phir agla kaam
 * - openOrder: naya order turant kholkar uska id deta hai
 * - saveLines: dishes save karta hai; fail ho to batata hai
 * - sendKot: KOT bhejta hai aur kitchen tak pahunchne par print ke liye deta hai
 * - setQuantity: dish ki quantity badalta hai
 * - setDiscount: discount badalta hai
 * - update: table, guest ya note badalta hai
 * - bill: pichhle badlav save hone ke baad bill banata hai
 * - pay: pichhle badlav save hone ke baad payment leta hai
 * - setServiceCharge: service charge hatata ya lagata hai
 * - logReprint: dobara print ka record bhejta hai
 * - split: alag bill banata hai
 * - merge: doosra order ismein jodta hai
 * - cancelSent: kitchen gayi dish cancel karta hai
 * - voidOrder: order radd karta hai
 * - reopen: bill wapas kholta hai
 * - whenSaved: order ke pichhle badlav save hone ke baad doosra kaam chalata hai
 */

'use client';

import { businessDate, formatMoney, ORDER_TYPES, orderEngine as engine } from '@pos/shared';
import type { OrderType, PaymentMethod } from '@pos/shared';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { errorMessage } from '@/lib/api';
import { t } from '@/lib/lang';
import { newId } from '@/lib/id';
import type { Kot, Order, OrderItem, PosMenu } from '@/lib/pos-types';
import { useSession } from '@/lib/session';
import { usePosActions } from './actions';
import { setDrafts, SkippedError, submit, submitNew } from './lane';
import type { Draft } from './use-pos';

/** A skipped step needs no message of its own: the one that failed has been reported. */
const reportFirst = (what: string, err: unknown) => {
  if (!(err instanceof SkippedError)) reportFailure(what, err);
};

/** Shown until the server hands out the real number. */
const NO_NUMBER = '…';

export const orderLabel = (order: Order) =>
  order.table
    ? t('Table {0}', order.table.name)
    : `${t(ORDER_TYPES[order.type])} #${order.orderNo}`;

/** Stays until dismissed: staff may already be busy with another table. */
export function reportFailure(what: string, err: unknown) {
  toast.error(what, { description: errorMessage(err), duration: Infinity, closeButton: true });
}

/**
 * The POS actions as the screens use them. Opening orders, adding lines, KOTs,
 * discounts and guest details show at once and save in the background. Bills,
 * payments and cancellations wait for the server, after everything before them.
 */
export function useInstantActions(menu: PosMenu) {
  const queryClient = useQueryClient();
  const { outletId } = useSession();
  const direct = usePosActions(menu);

  /** The order as last saved, without changes still on their way. */
  function saved(id: string) {
    const order = queryClient.getQueryData<Order>(['order', id]);
    if (!order) throw new Error('This order could not be loaded. Open it again.');
    return order;
  }

  function saveLines(order: Order, lines: Draft[]) {
    if (!lines.length) return Promise.resolve();
    setDrafts(order.id, (list) => list.filter((d) => !lines.some((l) => l.key === d.key)));
    return submit(order.id, () => direct.sendLines(saved(order.id), lines), {
      apply: (o) => {
        const missing = lines.filter((l) => !o.items.some((i) => i.id === l.key));
        return missing.length
          ? engine.addItems(
              o,
              missing.map((l) => ({ ...l, id: l.key })),
              menu,
            )
          : o;
      },
    }).then(
      () => {},
      (err) => {
        // give the lines back so nothing has to be entered again
        setDrafts(order.id, (list) => [
          ...lines.filter((l) => !list.some((d) => d.key === l.key)),
          ...list,
        ]);
        throw err;
      },
    );
  }

  /** Lines first, then the step that needs them; the first failure is the one reported. */
  async function after<T>(order: Order, lines: Draft[], next: () => Promise<T>) {
    const first = saveLines(order, lines);
    const second = next();
    second.catch(() => {}); // if the lines fail, that is the error to show
    await first;
    return second;
  }

  return {
    /** Returns the new order's id straight away. */
    openOrder(input: { type: OrderType; tableId?: string }) {
      const id = newId();
      const table = menu.tables.find((t) => t.id === input.tableId);
      const provisional = engine.newOrder({
        id,
        outletId,
        orderNo: NO_NUMBER,
        businessDate: businessDate(new Date(), menu.outlet.timezone, menu.outlet.dayStartTime),
        type: input.type,
        table: table ? { id: table.id, name: table.name } : null,
      });
      submitNew(provisional, () => direct.createOrder({ ...input, id })).catch((err) =>
        reportFailure(
          table ? `Table ${table.name} was not opened` : 'The new order was not opened',
          err,
        ),
      );
      return id;
    },

    saveLines(order: Order, lines: Draft[]) {
      saveLines(order, lines).catch((err) =>
        reportFirst(`${orderLabel(order)}: items not saved`, err),
      );
    },

    /** Resolves with the KOTs to print once the kitchen really has them. */
    sendKot(order: Order, lines: Draft[]): Promise<Kot[]> {
      return after(order, lines, () =>
        submit(order.id, () => direct.sendKot(saved(order.id), []), {
          apply: (o) => engine.sendToKitchen(o, NO_NUMBER).order,
        }),
      );
    },

    setQuantity(order: Order, item: OrderItem, quantity: number) {
      submit(
        order.id,
        async () => {
          const current = saved(order.id).items.find((i) => i.id === item.id);
          if (!current) throw new Error('This item is no longer on the order');
          await direct.setQuantity(saved(order.id), current, quantity);
        },
        {
          key: `qty:${item.id}`,
          apply: (o) =>
            o.items.some((i) => i.id === item.id && i.status === 'PENDING')
              ? engine.setQuantity(o, item.id, quantity, menu)
              : o,
        },
      ).catch((err) => reportFirst(`${orderLabel(order)}: ${item.itemName} was not changed`, err));
    },

    setDiscount(order: Order, discount: Parameters<typeof direct.setDiscount>[1]) {
      submit(order.id, () => direct.setDiscount(saved(order.id), discount), {
        apply: (o) => engine.setDiscount(o, discount, menu),
      }).catch((err) => reportFirst(`${orderLabel(order)}: discount not changed`, err));
    },

    update(order: Order, patch: Parameters<typeof direct.update>[1]) {
      submit(order.id, () => direct.update(saved(order.id), patch), {
        apply: (o) => engine.update(o, patch, menu),
      }).catch((err) => reportFirst(`${orderLabel(order)}: changes not saved`, err));
    },

    bill(order: Order, lines: Draft[]) {
      return after(order, lines, () => submit(order.id, () => direct.bill(saved(order.id), [])));
    },

    /** `due` is what staff saw when they took the money. */
    pay(
      order: Order,
      lines: Draft[],
      payments: { id: string; method: PaymentMethod; amount: number; reference?: string }[],
      due: number,
      onKots: (kots: Kot[]) => void,
    ) {
      return after(order, lines, () =>
        submit(order.id, async () => {
          const current = saved(order.id);
          const now = Number(current.grandTotal) - Number(current.paidTotal);
          if (Math.abs(now - due) > 0.009)
            throw new Error(`The amount due is now ${formatMoney(now)}. Check it and try again.`);
          return direct.pay(current, payments, onKots);
        }),
      );
    },

    setServiceCharge: (order: Order, removed: boolean) =>
      submit(order.id, () => direct.setServiceCharge(saved(order.id), removed)),

    logReprint(order: Order) {
      // the paper is out already; a missing record must not stop the cashier
      submit(order.id, () => direct.logReprint(order)).catch(() => {});
    },

    split: (order: Order, lines: Draft[], items: { itemId: string; quantity: number }[]) =>
      after(order, lines, () =>
        submit(order.id, () => direct.split(saved(order.id), newId(), items)),
      ),

    merge: (order: Order, lines: Draft[], from: Order) =>
      after(order, lines, () => submit(order.id, () => direct.merge(saved(order.id), from))),

    cancelSent: (order: Order, item: OrderItem, reason: string) =>
      submit(order.id, () => direct.cancelSent(saved(order.id), item, reason)),

    voidOrder: (order: Order, reason: string) =>
      submit(order.id, () => direct.voidOrder(saved(order.id), reason)),

    reopen: (order: Order, reason: string) =>
      submit(order.id, () => direct.reopen(saved(order.id), reason)),

    /** Any other request for this order, once its earlier changes are saved. */
    whenSaved: <T>(order: Order, task: () => Promise<T>) => submit(order.id, task),
  };
}
