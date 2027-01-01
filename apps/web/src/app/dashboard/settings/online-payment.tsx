'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { Skeleton } from '@/components/ui/misc';
import { api, errorMessage } from '@/lib/api';

type Answer = { account: { keyId: string; test: boolean } | null };

/** The restaurant's own Razorpay account, so guests can pay the bill from their phone. */
export function OnlinePayment({ outletId }: { outletId: string }) {
  const queryClient = useQueryClient();
  const key = ['razorpay', outletId];
  const path = `/outlets/${outletId}/razorpay`;
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');

  const current = useQuery({ queryKey: key, queryFn: () => api<Answer>(path) });
  const account = current.data?.account;

  const connect = useMutation({
    mutationFn: () => api<Answer>(path, { method: 'PUT', body: { keyId, keySecret } }),
    onSuccess: (answer) => {
      queryClient.setQueryData(key, answer);
      setKeyId('');
      toast.success('Razorpay connected');
    },
    onError: (err) => toast.error(errorMessage(err)),
    // not kept on the page longer than needed
    onSettled: () => setKeySecret(''),
  });
  const disconnect = useMutation({
    mutationFn: () => api(path, { method: 'DELETE' }),
    onSuccess: () => {
      queryClient.setQueryData<Answer>(key, { account: null });
      toast.success('Razorpay disconnected');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <section
      aria-label="Online payment"
      className="mt-5 space-y-4 rounded-xl border border-line p-4"
    >
      <div>
        <p className="text-[13px] font-medium">Online payment</p>
        <p className="text-xs text-ink-faint">
          Guests pay the printed bill from their phone. The money goes to your own Razorpay account.
          Saved separately.
        </p>
      </div>
      {current.isLoading ? (
        <Skeleton className="h-10" />
      ) : account ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-[13px]">
              Connected <span className="block truncate font-mono text-xs">{account.keyId}</span>
            </p>
            <Button
              variant="secondary"
              size="sm"
              loading={disconnect.isPending}
              onClick={() => {
                if (window.confirm('Stop taking online payments at this outlet?'))
                  disconnect.mutate();
              }}
            >
              Disconnect
            </Button>
          </div>
          {account.test && (
            <p role="status" className="rounded-lg bg-danger/[0.08] px-3 py-2 text-[13px]">
              These are test keys. Bills get marked as paid without real money. Connect the live
              keys before guests use it.
            </p>
          )}
        </>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            connect.mutate();
          }}
        >
          <Field label="Key ID" hint="Razorpay dashboard: Account & Settings, API keys">
            {(id) => (
              <Input
                id={id}
                value={keyId}
                onChange={(e) => setKeyId(e.target.value.trim())}
                placeholder="rzp_live_…"
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                required
              />
            )}
          </Field>
          <Field label="Key Secret" hint="Stored encrypted and never shown again">
            {(id) => (
              <Input
                id={id}
                type="password"
                value={keySecret}
                onChange={(e) => setKeySecret(e.target.value.trim())}
                autoComplete="new-password"
                className="font-mono"
                required
              />
            )}
          </Field>
          <Button type="submit" variant="secondary" loading={connect.isPending}>
            Connect Razorpay
          </Button>
        </form>
      )}
    </section>
  );
}
