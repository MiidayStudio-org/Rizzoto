/*
 * YEH FILE KYA KARTI HAI: Doosri jagah badlav hone par screen ko apne aap refresh karta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - useLive: outlet ke live updates sunta hai
 * - wait: agli baar kitni der baad puchhna hai; screen shaant ho to zyada der
 * - wake: koi screen chhue to turant puchhta hai
 * - poll: thodi-thodi der mein server se puchhta hai ki kuch badla kya
 * - connect: live stream ka connection kholta hai
 * - start: stream ya poll mein se sahi tarika chunta hai
 */

'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

type Event = { type: 'order' | 'kot' | 'table' | 'shift' | 'menu' | 'qr' | 'ping'; id?: string };

const KEYS: Record<Exclude<Event['type'], 'ping'>, string[][]> = {
  order: [['orders-active'], ['order']],
  table: [['orders-active']],
  kot: [['kitchen']],
  shift: [['shift']],
  menu: [['pos-menu'], ['qr-orders']],
  qr: [['qr-orders']],
};

const MINUTE = 60_000;

/**
 * Node uses SSE; Workers use shared invalidation markers with bounded polling.
 * A screen where nothing happens asks less often, down to every `slowest` ms,
 * so tills left open all night don't keep the server busy.
 */
export function useLive(
  outletId: string | undefined,
  onEvent?: (e: Event) => void,
  slowest = 20_000,
) {
  const queryClient = useQueryClient();
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!outletId) return;
    let source: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;
    let closed = false;
    let reconnecting = false;
    const abort = new AbortController();
    let versions: Record<string, string> | undefined;
    let lastRefresh = Date.now();
    let lastActive = Date.now();
    let polling = false;

    const wait = () => {
      const quiet = Date.now() - lastActive;
      if (quiet < 2 * MINUTE) return 5000;
      return Math.min(quiet < 10 * MINUTE ? 10_000 : 20_000, slowest);
    };
    const wake = () => {
      const slow = wait() > 5000;
      lastActive = Date.now();
      // someone is back at the screen: catch up now, not at the next turn
      if (!slow || polling || closed || !versions) return;
      clearTimeout(retry);
      void poll();
    };

    const poll = async () => {
      let delay: number | undefined;
      polling = true;
      try {
        if (document.visibilityState === 'hidden' || !navigator.onLine) return;
        const response = await fetch(`/api/events/poll?outletId=${encodeURIComponent(outletId)}`, {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]),
          cache: 'no-store',
        });
        if (response.status === 401 || response.status === 403) {
          closed = true;
          return;
        }
        if (!response.ok) throw new Error('Live updates unavailable');
        const next = (await response.json()) as Record<string, string>;
        for (const type of Object.keys(KEYS) as Exclude<Event['type'], 'ping'>[]) {
          if (versions && next[type] !== versions[type]) {
            lastActive = Date.now();
            for (const key of KEYS[type]) queryClient.invalidateQueries({ queryKey: key });
            handler.current?.({ type });
          }
        }
        // Recover from a missed publication or a period spent offline/backgrounded.
        if (!versions || Date.now() - lastRefresh >= 3 * MINUTE) {
          queryClient.invalidateQueries();
          lastRefresh = Date.now();
        }
        versions = next;
      } catch {
        delay = 15_000;
      } finally {
        polling = false;
        if (!closed) retry = setTimeout(poll, delay ?? wait());
      }
    };

    const connect = () => {
      source = new EventSource(`/api/events?outletId=${outletId}`);
      source.onmessage = (msg) => {
        const event = JSON.parse(msg.data) as Event;
        if (event.type === 'ping') return;
        for (const key of KEYS[event.type] ?? []) queryClient.invalidateQueries({ queryKey: key });
        handler.current?.(event);
      };
      source.onerror = () => {
        source?.close();
        reconnecting = true;
        if (!closed) retry = setTimeout(connect, 3000);
      };
      source.onopen = () => {
        // catch up on anything missed while the connection was down
        if (reconnecting) queryClient.invalidateQueries();
        reconnecting = false;
      };
    };
    const start = async () => {
      try {
        const response = await fetch('/api/events/transport', {
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]),
          cache: 'no-store',
        });
        if (response.status === 401 || response.status === 403) return;
        if (!response.ok) throw new Error('Transport unavailable');
        const { transport } = await response.json();
        if (!closed) {
          if (transport === 'poll') void poll();
          else connect();
        }
      } catch {
        if (!closed) retry = setTimeout(start, 5000);
      }
    };
    void start();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    document.addEventListener('visibilitychange', wake);

    return () => {
      closed = true;
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
      document.removeEventListener('visibilitychange', wake);
      abort.abort();
      clearTimeout(retry);
      source?.close();
    };
  }, [outletId, queryClient, slowest]);
}
