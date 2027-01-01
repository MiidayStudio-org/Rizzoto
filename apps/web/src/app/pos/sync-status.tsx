/*
 * YEH FILE KYA KARTI HAI: Batata hai ki till offline hai, sync ho raha hai ya kuch bhej nahi paaya.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - SyncStatus: sync ka haal dikhane wali patti
 * - NotSynced: jo orders server ne nahi maane, unhe dobara bhejne ya hatane ka popup
 * - reload: fail hue kaamon ki list dobara laata hai
 * - retry: order ko dobara bhejta hai, chaho to doosri table par
 */

'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { errorMessage } from '@/lib/api';
import { t } from '@/lib/lang';
import type { Mutation } from '@/offline/db';
import { useOfflineState } from '@/offline/state';
import { discardFailed, failedMutations, retryFailed, SKIPPED, tableOf } from '@/offline/sync';
import { MoveTableDialog } from './dialogs';
import { isSaving, useLanes } from './lane';
import { useActiveOrders, usePosMenu } from './use-pos';

/** Tells staff the till is offline, still syncing, or has something it couldn't send. */
export function SyncStatus() {
  const state = useOfflineState();
  const [open, setOpen] = useState(false);
  useLanes();

  // stays up while steps are tried again, when none counts as failed
  if (state.failed > 0 || open)
    return <NotSynced count={state.failed} online={state.online} open={open} setOpen={setOpen} />;

  if (!state.online) {
    return (
      <span className="mr-1 inline-flex items-center gap-1.5 rounded-md bg-ink px-2 py-1 text-xs font-medium text-on-ink">
        <CloudOff className="size-3.5" /> {t('Offline')}
        {state.pending > 0 && (
          <span className="tabular text-on-ink/70">
            · {state.pending} {t('waiting')}
          </span>
        )}
      </span>
    );
  }

  if (state.pending > 0) {
    return (
      <span className="mr-1 inline-flex items-center gap-1.5 rounded-md bg-ink/[0.05] px-2 py-1 text-xs text-ink-soft">
        <RefreshCw className="size-3.5 animate-spin" /> {t('Syncing')} {state.pending}
      </span>
    );
  }

  if (isSaving()) {
    return (
      <span className="mr-1 inline-flex items-center gap-1.5 px-2 py-1 text-xs text-ink-faint">
        <RefreshCw className="size-3.5 animate-spin" /> {t('Saving')}
      </span>
    );
  }

  return null;
}

/** Orders the server refused, each with what staff can do about it. */
function NotSynced({
  count,
  online,
  open,
  setOpen,
}: {
  count: number;
  online: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const menu = usePosMenu();
  const active = useActiveOrders();
  const [failed, setFailed] = useState<Mutation[]>([]);
  const [moving, setMoving] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const reload = () => failedMutations().then(setFailed);
  useEffect(() => {
    if (open) void reload();
  }, [open, count]);

  const orders = [...new Set(failed.map((m) => m.orderId))].map((id) => ({
    id,
    steps: failed.filter((m) => m.orderId === id),
  }));
  const busyTables = new Set((active.data ?? []).flatMap((o) => o.tableId ?? []));

  async function retry(orderId: string, table?: { id: string; name: string }) {
    setMoving(null);
    setBusy(orderId);
    try {
      const left = await retryFailed(orderId, queryClient, table);
      if (left)
        toast.error(
          left.error ??
            t('Could not reach the server. It will be sent when the connection is back.'),
        );
      else {
        toast.success(t('Order synced'));
        if (!(await failedMutations()).length) setOpen(false);
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
      void reload();
    }
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="mr-1 inline-flex items-center gap-1.5 rounded-md bg-danger/[0.08] px-2 py-1 text-xs font-medium text-danger"
      >
        <TriangleAlert className="size-3.5" /> {count} {t('not synced')}
      </button>
      <Sheet
        open={open && moving === null}
        onClose={() => setOpen(false)}
        title={t("Couldn't sync")}
        description={t(
          'The server refused these. Fix the reason, then try again. Nothing has to be typed in again.',
        )}
      >
        <ul className="space-y-4">
          {orders.map(({ id, steps }) => {
            const first = steps.find((m) => m.error !== SKIPPED) ?? steps[0];
            return (
              <li key={id} className="rounded-xl border border-line p-4">
                <p className="text-[13px] font-medium">{first.label}</p>
                <p role="alert" className="mt-0.5 text-[13px] text-danger">
                  {first.error}
                </p>
                <p className="mt-1 text-xs text-ink-faint">
                  {new Date(first.createdAt).toLocaleString('en-IN', {
                    dateStyle: 'short',
                    timeStyle: 'short',
                  })}
                  {steps.length > 1 &&
                    ` · then ${steps
                      .filter((m) => m !== first)
                      .map((m) => m.label)
                      .join(', ')}`}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    loading={busy === id}
                    disabled={!online || busy !== null}
                    onClick={() => retry(id)}
                  >
                    {t('Try again')}
                  </Button>
                  {tableOf(first) && menu.data && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!online || busy !== null}
                      onClick={() => setMoving(id)}
                    >
                      {t('Choose another table')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto"
                    disabled={busy !== null}
                    onClick={() => {
                      if (
                        window.confirm(t('Discard this? It will not reach the server or reports.'))
                      )
                        void discardFailed(id).then(async () => {
                          await reload();
                          if (!(await failedMutations()).length) setOpen(false);
                        });
                    }}
                  >
                    {t('Discard')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      </Sheet>
      {menu.data && (
        <MoveTableDialog
          open={moving !== null}
          menu={menu.data}
          busyTables={busyTables}
          current={null}
          onClose={() => setMoving(null)}
          onMove={(tableId) =>
            retry(
              moving!,
              menu.data.tables.find((t) => t.id === tableId),
            )
          }
        />
      )}
    </>
  );
}
