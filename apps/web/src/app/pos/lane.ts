/*
 * YEH FILE KYA KARTI HAI: Har order ke kaam ko ek line mein chalata hai, taaki badlav sahi kram mein
 *   server tak jaayein.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class SkippedError: pehla kaam fail hone par ruke hue kaam ka error
 * - warnBeforeClosing: kaam baaki ho to browser band karne se pehle chetavni deta hai
 * - changed: sab screens ko batata hai ki kuch badla
 * - subscribe: badlav sunne wale ko jodta hai
 * - useLanes: badlav hone par screen ko dobara banwata hai
 * - submit: order ki line mein naya kaam daalta hai
 * - runAfter: pichhla kaam poora hone ke baad agla chalata hai
 * - submitNew: naya order turant dikhata hai aur peeche se banata hai
 * - isCreating: order abhi ban raha hai ya nahi
 * - wasNotCreated: order banne mein fail hua tha ya nahi
 * - isSaving: kuch save hona baaki hai ya nahi
 * - withPending: saved order ke upar baaki badlav laga kar deta hai
 * - withPendingList: saare chal rahe orders deta hai, jo abhi ban rahe hain woh bhi
 * - allSaved: sab kuch save hone tak rukta hai
 * - getDrafts: order ki bina bheji dishes deta hai
 * - setDrafts: order ki bina bheji dishes badalta hai
 * - forgetDrafts: saari bina bheji dishes hata deta hai
 */

'use client';

import { useSyncExternalStore } from 'react';
import type { Order } from '@/lib/pos-types';
import type { Draft } from './use-pos';

// What makes the POS feel instant. Every change to an order joins that order's
// own lane: the screen shows it at once, while the requests go to the server
// one by one in the order staff made them. The query cache only ever holds
// what was really saved; changes still on their way are drawn on top of it, so
// a refused one disappears by itself.

type Op = {
  /** the change as shown on screen; must be safe to apply to an order that already has it */
  apply?: (order: Order) => Order;
  task: () => Promise<unknown>;
  /** a newer change with the same key replaces this one while it is still waiting */
  key?: string;
  started: boolean;
  done: Promise<unknown>;
};

type Lane = {
  ops: Op[];
  /** the order on screen until the server has created it */
  provisional?: Order;
};

/** Not sent because an earlier change to the same order failed. */
export class SkippedError extends Error {}

const lanes = new Map<string, Lane>();
const drafts = new Map<string, Draft[]>();
const notCreated = new Set<string>();
const NO_DRAFTS: Draft[] = [];

let version = 0;
const listeners = new Set<() => void>();

const warnBeforeClosing = (e: BeforeUnloadEvent) => e.preventDefault();

function changed() {
  version++;
  if (lanes.size) window.addEventListener('beforeunload', warnBeforeClosing);
  else window.removeEventListener('beforeunload', warnBeforeClosing);
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders on every change here; use the number as a memo dependency. */
export const useLanes = () =>
  useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );

export function submit<T>(
  orderId: string,
  task: () => Promise<T>,
  { apply, key }: { apply?: Op['apply']; key?: string } = {},
): Promise<T> {
  const lane = lanes.get(orderId) ?? { ops: [] };
  lanes.set(orderId, lane);

  const last = lane.ops.at(-1);
  if (last && key && last.key === key && !last.started) {
    last.apply = apply;
    last.task = task;
    changed();
    return last.done as Promise<T>;
  }

  const op: Op = { apply, task, key, started: false, done: Promise.resolve() };
  lane.ops.push(op);
  op.done = runAfter(last, op, lane, orderId);
  changed();
  return op.done as Promise<T>;
}

async function runAfter(previous: Op | undefined, op: Op, lane: Lane, orderId: string) {
  try {
    if (previous) {
      await previous.done.catch(() => {
        throw new SkippedError('An earlier change to this order failed. Check it and try again.');
      });
    }
    op.started = true;
    return await op.task();
  } finally {
    lane.ops = lane.ops.filter((o) => o !== op);
    if (!lane.ops.length) lanes.delete(orderId);
    changed();
  }
}

/** Shows a new order right away and creates it behind the scenes. */
export function submitNew(provisional: Order, create: () => Promise<Order>) {
  const { id } = provisional;
  lanes.set(id, { ops: [], provisional });
  return submit(id, async () => {
    try {
      return await create();
    } catch (err) {
      notCreated.add(id);
      drafts.delete(id);
      throw err;
    } finally {
      const lane = lanes.get(id);
      if (lane) lane.provisional = undefined;
    }
  });
}

export const isCreating = (id: string) => Boolean(lanes.get(id)?.provisional);
export const wasNotCreated = (id: string) => notCreated.has(id);
export const isSaving = () => lanes.size > 0;

/** The saved order with everything still on its way drawn on top. */
export function withPending(id: string, saved: Order | undefined) {
  const lane = lanes.get(id);
  const base = saved ?? lane?.provisional;
  if (!base || !lane) return base;
  return lane.ops.reduce((order, op) => (op.apply ? op.apply(order) : order), base);
}

/** The outlet's open orders, including ones the server hasn't created yet. */
export function withPendingList(outletId: string, saved: Order[]) {
  const known = new Set(saved.map((o) => o.id));
  const fresh = [...lanes.values()].flatMap(({ provisional }) =>
    provisional && provisional.outletId === outletId && !known.has(provisional.id)
      ? [provisional]
      : [],
  );
  return [...saved, ...fresh].map((o) => withPending(o.id, o)!);
}

/** Resolves once nothing is on its way, e.g. before signing out. */
export async function allSaved() {
  while (lanes.size) {
    await Promise.allSettled([...lanes.values()].flatMap((l) => l.ops.map((o) => o.done)));
  }
}

// ---- lines not sent yet ------------------------------------------------------
// Kept here, not in the order screen, so lines the server refused are still
// there when staff come back to the order.

export const getDrafts = (orderId: string) => drafts.get(orderId) ?? NO_DRAFTS;

export function setDrafts(orderId: string, next: Draft[] | ((list: Draft[]) => Draft[])) {
  const list = typeof next === 'function' ? next(getDrafts(orderId)) : next;
  if (list.length) drafts.set(orderId, list);
  else drafts.delete(orderId);
  changed();
}

export function forgetDrafts() {
  drafts.clear();
  changed();
}
