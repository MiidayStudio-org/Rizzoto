'use client';

import { useMutation } from '@tanstack/react-query';
import { Printer, RefreshCw } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { api, errorMessage } from '@/lib/api';
import { esc, printPage } from '@/lib/print';
import { useSession } from '@/lib/session';

type Code = { table: { id: string; name: string }; url: string; svg: string };

const draw = async <T extends { url: string }>(code: T) => ({
  ...code,
  svg: await QRCode.toString(code.url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }),
});

/** One QR code per table, to print and put on the tables. */
export function QrSheet({
  open,
  onClose,
  outletId,
}: {
  open: boolean;
  onClose: () => void;
  outletId: string;
}) {
  const { me } = useSession();
  const outlet = me.outlets.find((o) => o.id === outletId);
  const [codes, setCodes] = useState<Code[]>();

  const load = useMutation({
    mutationFn: async () =>
      Promise.all(
        (await api<Omit<Code, 'svg'>[]>(`/outlets/${outletId}/qr-codes`, { method: 'POST' })).map(
          draw,
        ),
      ),
    onSuccess: setCodes,
    onError: (err) => toast.error(errorMessage(err)),
  });
  const { mutate } = load;
  useEffect(() => {
    if (!open) return;
    setCodes(undefined);
    mutate();
  }, [open, outletId, mutate]);

  const replace = useMutation({
    mutationFn: async (code: Code) => {
      const { url } = await api<{ url: string }>(`/tables/${code.table.id}/qr-code/replace`, {
        method: 'POST',
      });
      return draw({ table: code.table, url });
    },
    onSuccess: (fresh) => {
      setCodes((old) => old?.map((c) => (c.table.id === fresh.table.id ? fresh : c)));
      toast.success(`New code for ${fresh.table.name}. Print it, the old one no longer works.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      width="lg"
      title="QR codes"
      description="Guests scan the code on their table to see the menu and order. Staff accept each order on the POS before it reaches the kitchen."
      footer={
        <Button
          className="w-full"
          disabled={!codes?.length}
          onClick={() => codes && printPage(cardsHtml(codes, outlet?.name ?? ''))}
        >
          <Printer className="size-4" /> Print all {codes?.length ?? ''}
        </Button>
      }
    >
      {codes ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {codes.map((code) => (
            <li key={code.table.id} className="rounded-2xl border border-line p-3 text-center">
              <a href={code.url} target="_blank" rel="noreferrer" title="Open what guests see">
                <span
                  className="block overflow-hidden rounded-lg bg-white [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: code.svg }}
                />
              </a>
              <p className="mt-2 text-sm font-semibold">{code.table.name}</p>
              <div className="mt-1 flex justify-center gap-1">
                <button
                  onClick={() => printPage(cardsHtml([code], outlet?.name ?? ''))}
                  className="rounded-lg p-2 text-ink-faint hover:bg-ink/[0.04] hover:text-ink"
                  aria-label={`Print the code for ${code.table.name}`}
                >
                  <Printer className="size-4" />
                </button>
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        `Make a new code for ${code.table.name}? The printed one will stop working.`,
                      )
                    )
                      replace.mutate(code);
                  }}
                  disabled={replace.isPending}
                  className="rounded-lg p-2 text-ink-faint hover:bg-ink/[0.04] hover:text-ink"
                  aria-label={`Replace the code for ${code.table.name}`}
                  title="Replace, if the code was copied or misused"
                >
                  <RefreshCw className="size-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : load.isError ? (
        <div className="grid justify-items-center gap-3 py-16 text-sm text-ink-soft">
          Could not load the codes.
          <Button variant="secondary" onClick={() => mutate()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="grid place-items-center py-20 text-ink-faint">
          <Spinner />
        </div>
      )}
    </Sheet>
  );
}

/** A4, six cards to a page with lines to cut along. */
function cardsHtml(codes: Code[], outletName: string) {
  const cards = codes
    .map(
      (c) => `<div class="card">
        <div class="name">${esc(outletName)}</div>
        ${c.svg}
        <div class="table">Table ${esc(c.table.name)}</div>
        <div class="hint">Scan with your phone camera to see the menu and order</div>
      </div>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>QR codes</title><style>
    @page { size: A4; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; color: #000; }
    .page { display: grid; grid-template-columns: 1fr 1fr; }
    .card { height: 92mm; padding: 5mm; border: 1px dashed #999; text-align: center; break-inside: avoid; display: flex; flex-direction: column; align-items: center; justify-content: center; }
    .card svg { width: 52mm; height: 52mm; }
    .name { font-size: 15px; font-weight: 600; }
    .table { font-size: 22px; font-weight: 700; }
    .hint { font-size: 11px; margin-top: 1mm; }
  </style></head><body><div class="page">${cards}</div></body></html>`;
}
