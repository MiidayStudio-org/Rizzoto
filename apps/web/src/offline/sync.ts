/*
 * YEH FILE KYA KARTI HAI: Offline kiya kaam internet aane par server ko bhejta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - enqueue: kaam ko bhejne ki line mein daalta hai
 * - refreshCounts: kitna baaki aur kitna fail hai, dobara ginta hai
 * - flush: line ka kaam bhejna shuru karta hai; ek waqt mein ek hi baar
 * - send: purane se naye ke kram mein ek-ek kaam bhejta hai
 * - keepServerCopy: sab bhejne ke baad server ki copy ko sahi maanta hai
 * - failedMutations: server ne jo kaam mana kiye, unki list deta hai
 * - failedOf: ek order ke mana hue kaam dhoondhta hai
 * - retryFailed: mana hue kaam dobara bhejta hai, chaho to doosri table par
 * - left: order ka jo kaam abhi baaki hai, woh deta hai
 * - tableOf: kaam kis table ke liye tha, woh deta hai
 * - discardFailed: order ke mana hue kaam hamesha ke liye hata deta hai
 */

import type { QueryClient } from '@tanstack/react-query';
import { api, ApiError, isOffline } from '@/lib/api';
import type { Order } from '@/lib/pos-types';
import { db, type Mutation } from './db';
import { getOfflineState, setOfflineState } from './state';
import { offlineIdentity } from './cache';

// Replies that mean "this already happened", which is fine when replaying
const ALREADY_DONE = ['Nothing new to send to the kitchen', 'Already voided'];

export const SKIPPED = 'Skipped because an earlier step failed';

export async function enqueue(mutation: Omit<Mutation, 'status' | 'createdAt'>) {
  const me = await offlineIdentity();
  await db().outbox.add({
    ...mutation,
    userId: me.user.id,
    tenantId: me.business.id,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });
  await refreshCounts();
}

export async function refreshCounts() {
  const [pending, failed] = await Promise.all([
    db().outbox.where('status').equals('pending').count(),
    db().outbox.where('status').equals('failed').count(),
  ]);
  setOfflineState({ pending, failed });
}

let running: Promise<void> | null = null;

/**
 * Send the outbox to the server, oldest first. Stops at the first network
 * error and tries again later; a request the server refuses is parked as
 * failed, together with anything after it for the same order. Callers share
 * one run, and each waits for it to end.
 */
export async function flush(queryClient: QueryClient) {
  if (!running && !getOfflineState().online) return;
  running ??= send(queryClient);
  return running;
}

async function send(queryClient: QueryClient) {
  setOfflineState({ syncing: true });

  try {
    for (;;) {
      const next = await db().outbox.where('status').equals('pending').first();
      if (!next) break;
      if (!next.userId || !next.tenantId) {
        await db().outbox.update(next.seq!, {
          status: 'failed',
          error:
            'This work predates session tracking. Review it against the server before re-entering it.',
        });
        continue;
      }
      let me;
      try {
        me = await offlineIdentity();
      } catch {
        break;
      }
      if (next.userId !== me.user.id || next.tenantId !== me.business.id) break;
      // never ahead of an earlier step that is waiting for someone to look at it
      const stuck = await db()
        .outbox.where('orderId')
        .equals(next.orderId)
        .filter((m) => m.status === 'failed' && m.seq! < next.seq!)
        .count();
      if (stuck) {
        await db().outbox.update(next.seq!, { status: 'failed', error: SKIPPED });
        continue;
      }

      try {
        const result = await api<unknown>(next.path, { method: next.method, body: next.body });
        await db().outbox.delete(next.seq!);
        await keepServerCopy(next.orderId, result);
      } catch (err) {
        if (isOffline(err)) break;
        if (err instanceof ApiError && err.status === 401) break;
        if (err instanceof ApiError && err.status >= 500) break;

        const message = err instanceof Error ? err.message : 'Could not sync';
        if (ALREADY_DONE.includes(message)) {
          await db().outbox.delete(next.seq!);
          continue;
        }
        await db()
          .outbox.where('orderId')
          .equals(next.orderId)
          .modify((m) => {
            if (m.status === 'pending') {
              m.status = 'failed';
              m.error = m.seq === next.seq ? message : SKIPPED;
            }
          });
      }
      await refreshCounts();
    }
  } finally {
    running = null;
    await refreshCounts();
    setOfflineState({ syncing: false });
    queryClient.invalidateQueries({ queryKey: ['orders-active'] });
    queryClient.invalidateQueries({ queryKey: ['order'] });
  }
}

/** Once nothing else is queued for an order, the server's copy wins. */
async function keepServerCopy(orderId: string, result: unknown) {
  const order = (
    result && typeof result === 'object' && 'order' in result ? result.order : result
  ) as Order;
  if (!order || typeof order !== 'object' || order.id !== orderId || !Array.isArray(order.items))
    return;
  const queued = await db().outbox.where('orderId').equals(orderId).count();
  if (!queued) await db().orders.put(order);
}

export async function failedMutations() {
  return db().outbox.where('status').equals('failed').toArray();
}

const failedOf = (orderId: string) =>
  db()
    .outbox.where('orderId')
    .equals(orderId)
    .filter((m) => m.status === 'failed');

/**
 * Sends an order's refused steps again, in the order staff made them. With a
 * `table`, the order goes there instead of the one that was taken. Returns the
 * first step that still did not reach the server, if any.
 */
export async function retryFailed(
  orderId: string,
  queryClient: QueryClient,
  table?: { id: string; name: string },
) {
  const me = await offlineIdentity();
  const steps = await failedOf(orderId).sortBy('seq');
  if (!steps.length) return undefined;
  // the queue only sends work of whoever is signed in
  if (steps.some((m) => m.userId !== me.user.id || m.tenantId !== me.business.id))
    throw new Error('Someone else made this order. Ask them to sign in here and try again.');

  const placing = table && steps.find((m) => tableOf(m));
  await db().transaction('rw', db().outbox, db().orders, async () => {
    if (placing) {
      await db().outbox.update(placing.seq!, {
        body: { ...(placing.body as object), tableId: table.id },
      });
      await db().orders.update(orderId, { tableId: table.id, table });
    }
    await failedOf(orderId).modify((m) => {
      m.status = 'pending';
      delete m.error;
    });
  });
  await refreshCounts();
  const left = () => db().outbox.where('orderId').equals(orderId).sortBy('seq');
  await flush(queryClient);
  // that run may already have been finishing when these steps were put back
  if ((await left())[0]?.status === 'pending') await flush(queryClient);
  return (await left())[0];
}

/** The table this step puts the order on, if it does. */
export const tableOf = (m: Mutation) => (m.body as { tableId?: string } | undefined)?.tableId;

/** Gives up on everything of this order that the server refused. */
export async function discardFailed(orderId: string) {
  await failedOf(orderId).delete();
  await refreshCounts();
}
