/*
 * YEH FILE KYA KARTI HAI: Table ke QR code dikhana, print karna aur naya banana.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - draw: link se QR ki tasveer (SVG) banata hai
 * - codesKey: QR data ko browser ki yaad mein rakhne ka naam banata hai
 * - useQrCodes: server se tables ke QR code laata hai
 * - QrSheet: QR codes ka panel; sab ya ek table ka
 * - print: QR cards print karta hai
 * - askReplace: puchhkar table ka naya QR banata hai; purana band ho jaata hai
 * - CodeImage: QR ki tasveer dikhata hai
 * - cardsHtml: print ke liye A4 par QR cards ka page banata hai
 */

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, RefreshCw } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, Sheet } from '@/components/ui/sheet';
import { Spinner } from '@/components/ui/spinner';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { esc, printPage } from '@/lib/print';
import { useSession } from '@/lib/session';

type Code = { table: { id: string; name: string }; url: string; svg: string };

const draw = async <T extends { url: string }>(code: T) => ({
  ...code,
  svg: await QRCode.toString(code.url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }),
});

// Under 'floor', so adding, renaming or switching off a table refreshes the codes too
const codesKey = (outletId: string) => ['floor', outletId, 'qr-codes'];

/** The code of every table in use. The server makes the missing ones. */
function useQrCodes(outletId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: codesKey(outletId),
    queryFn: async () => {
      const codes = await api<Omit<Code, 'svg'>[]>(`/outlets/${outletId}/qr-codes`, {
        method: 'POST',
      });
      // these may be the first codes: this screen now has orders to watch for
      const watching = queryClient.getQueryData<{ enabled: boolean }>(['qr-orders', outletId]);
      if (!watching?.enabled)
        void queryClient.invalidateQueries({ queryKey: ['qr-orders', outletId] });
      return Promise.all(codes.map(draw));
    },
    enabled: enabled && Boolean(outletId),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** The QR codes to print and put on the tables: all of them, or one table's. */
export function QrSheet({
  show,
  onClose,
  outletId,
}: {
  /** 'all', a table's id, or null while closed */
  show: string | null;
  onClose: () => void;
  outletId: string;
}) {
  const { me } = useSession();
  const outlet = me.outlets.find((o) => o.id === outletId);
  const queryClient = useQueryClient();
  const open = show !== null;
  const load = useQrCodes(outletId, open);
  const { refetch } = load;
  // Someone else may have replaced a code: never print one that stopped working
  useEffect(() => {
    if (open) void refetch();
  }, [open, refetch]);
  const ready = load.isSuccess && !load.isFetching;
  const codes = load.data?.filter((c) => show === 'all' || c.table.id === show);
  const one = codes?.[0];

  const replace = useMutation({
    mutationFn: async (code: Code) => {
      const { url } = await api<{ url: string }>(`/tables/${code.table.id}/qr-code/replace`, {
        method: 'POST',
      });
      return draw({ table: code.table, url });
    },
    onSuccess: (fresh) => {
      queryClient.setQueryData<Code[]>(codesKey(outletId), (old) =>
        old?.map((c) => (c.table.id === fresh.table.id ? fresh : c)),
      );
      toast.success(`New code for ${fresh.table.name}. Print it, the old one no longer works.`);
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const print = (list: Code[]) => printPage(cardsHtml(list, outlet?.name ?? ''));
  const askReplace = (code: Code) => {
    if (
      window.confirm(`Make a new code for ${code.table.name}? The printed one will stop working.`)
    )
      replace.mutate(code);
  };
  const pending = load.isError ? (
    <div className="grid justify-items-center gap-3 py-16 text-sm text-ink-soft">
      Could not load the code.
      <Button variant="secondary" onClick={() => void refetch()}>
        Try again
      </Button>
    </div>
  ) : (
    <div className="grid place-items-center py-20 text-ink-faint">
      <Spinner />
    </div>
  );

  return (
    <>
      <Dialog
        open={open && show !== 'all'}
        onClose={onClose}
        title={one ? `Table ${one.table.name}` : 'QR code'}
        actions={
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button disabled={!ready || !one} onClick={() => one && print([one])}>
              <Printer className="size-4" /> Print
            </Button>
          </>
        }
      >
        {one ? (
          <div className="text-center">
            <CodeImage code={one} className="mx-auto max-w-64" />
            <p className="mt-3 text-[13px]">Guests scan this to see the menu and order.</p>
            <button
              onClick={() => askReplace(one)}
              disabled={replace.isPending}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg p-2 text-[13px] text-ink-faint hover:text-ink"
              title="If the code was copied or misused"
            >
              <RefreshCw className="size-3.5" /> Make a new code
            </button>
          </div>
        ) : (
          pending
        )}
      </Dialog>

      <Sheet
        open={show === 'all'}
        onClose={onClose}
        width="lg"
        title="QR codes"
        description="Guests scan the code on their table to see the menu and order. Staff accept each order on the POS before it reaches the kitchen."
        footer={
          <Button
            className="w-full"
            disabled={!ready || !codes?.length}
            onClick={() => codes && print(codes)}
          >
            <Printer className="size-4" /> Print all {codes?.length ?? ''}
          </Button>
        }
      >
        {codes ? (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {codes.map((code) => (
              <li key={code.table.id} className="rounded-2xl border border-line p-3 text-center">
                <CodeImage code={code} />
                <p className="mt-2 text-sm font-semibold">{code.table.name}</p>
                <div className="mt-1 flex justify-center gap-1">
                  <button
                    onClick={() => print([code])}
                    disabled={!ready}
                    className="rounded-lg p-2 text-ink-faint hover:bg-ink/[0.04] hover:text-ink"
                    aria-label={`Print the code for ${code.table.name}`}
                  >
                    <Printer className="size-4" />
                  </button>
                  <button
                    onClick={() => askReplace(code)}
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
        ) : (
          pending
        )}
      </Sheet>
    </>
  );
}

function CodeImage({ code, className }: { code: Code; className?: string }) {
  return (
    <a
      href={code.url}
      target="_blank"
      rel="noreferrer"
      title="Open what guests see"
      className={cn('block', className)}
    >
      <span
        className="block overflow-hidden rounded-lg bg-white [&>svg]:w-full"
        dangerouslySetInnerHTML={{ __html: code.svg }}
      />
    </a>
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
