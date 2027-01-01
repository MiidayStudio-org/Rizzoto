/*
 * YEH FILE KYA KARTI HAI: Bill, KOT aur cancel parchi ka print (80mm ya 58mm printer ke liye).
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - esc: text ko HTML ke liye surakshit banata hai
 * - amount: paise ko 2 decimal mein likhta hai
 * - setPaper: outlet ke printer ka paper size yaad rakhta hai
 * - style: paper size ke hisaab se parchi ka design deta hai
 * - printHtml: parchi print karta hai; desktop app mein seedha printer par
 * - printPage: poore page ka print dialog kholta hai
 * - cleanup: print ke baad chhupa hua frame hata deta hai
 * - printKot: KOT ko uske station ke printer par bhejta hai; offline KOT ko station ke hisaab se
 *     alag karta hai
 * - byStation: cheezon ko station ke naam se baantta hai
 * - billHtml: bill ka print banata hai
 * - kotHtml: KOT ka print banata hai
 * - cancelHtml: kitchen ke liye "cancel" parchi banata hai
 */

import { ORDER_TYPES, PAYMENT_METHODS, type PaperWidth } from '@pos/shared';
import { toast } from 'sonner';
import type { Kot, Order, OrderItem } from './pos-types';

// Receipts are printed from a hidden iframe so the POS screen itself is never
// re-laid out for print. Widths match common 80mm and 58mm thermal printers.

export const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const amount = (v: string | number) => Number(v).toFixed(2);

type Kind = 'bill' | 'kot';

const paper: Record<Kind, PaperWidth> = { bill: 80, kot: 80 };

/** What the outlet's printers take; set whenever its settings load. */
export function setPaper(settings: { billPaper?: PaperWidth; kotPaper?: PaperWidth }) {
  paper.bill = settings.billPaper ?? 80;
  paper.kot = settings.kotPaper ?? 80;
}

/** The printed part is 72 mm on 80 mm paper and 48 mm on 58 mm paper. */
const style = (width: PaperWidth) => `
  @page { size: ${width}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: ${width === 58 ? 48 : 72}mm; margin: 0 auto; padding: 4mm 0; overflow-wrap: anywhere; font: ${width === 58 ? 10 : 12}px/1.35 ui-monospace, Menlo, Consolas, monospace; color: #000; }
  h1 { font-size: 15px; margin: 0; text-align: center; }
  .c { text-align: center; }
  .muted { font-size: 11px; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
  .row span:first-child { flex: 1; }
  hr { border: 0; border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { vertical-align: top; padding: 1px 0; }
  td.n { text-align: right; white-space: nowrap; padding-left: ${width === 58 ? 4 : 6}px; }
  .big { font-size: 15px; font-weight: 700; }
  .kot td { font-size: 14px; }
  .note { font-size: 11px; padding-left: 10px; }
`;

type Desktop = {
  print(html: string, kind: Kind, station?: string): Promise<void>;
  /** tells the desktop app which stations can have a printer; missing in older versions */
  setStations?(names: string[]): void;
};

export const desktopApp = () => (window as { rizzotoDesktop?: Desktop }).rizzotoDesktop;

/**
 * Prints a receipt. In the Rizzoto desktop app it goes straight to the bill
 * or kitchen printer; in a browser it opens the print dialog.
 */
export function printHtml(body: string, kind: Kind = 'bill', station?: string) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${style(paper[kind])}</style></head><body>${body}</body></html>`;
  const desktop = desktopApp();
  if (desktop) {
    desktop.print(html, kind, station).catch(() => {
      toast.error(kind === 'kot' ? 'KOT did not print' : 'Bill did not print', {
        description: 'Check the printer in Rizzoto settings',
      });
    });
    return;
  }
  printPage(html);
}

/** Prints a kitchen ticket where its dishes are made. */
export function printKot(kot: Kot) {
  if (kot.station) return printHtml(kotHtml(kot), 'kot', kot.station.name);
  // tickets made offline cover every station at once
  for (const [name, items] of byStation(kot.items, (i) => i.station?.name))
    printHtml(kotHtml({ ...kot, items, station: name ? { name } : null }), 'kot', name);
}

export function byStation<T>(list: T[], nameOf: (row: T) => string | undefined) {
  const groups = new Map<string | undefined, T[]>();
  for (const row of list) groups.set(nameOf(row), [...(groups.get(nameOf(row)) ?? []), row]);
  return groups;
}

/** Opens the print dialog for a complete page. */
export function printPage(html: string) {
  const frame = document.createElement('iframe');
  frame.style.cssText =
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);

  const doc = frame.contentDocument!;
  doc.open();
  doc.write(html);
  doc.close();

  const win = frame.contentWindow!;
  const cleanup = () => setTimeout(() => frame.remove(), 500);
  win.onafterprint = cleanup;
  setTimeout(() => {
    win.focus();
    win.print();
    // some browsers never fire afterprint
    setTimeout(cleanup, 60_000);
  }, 50);
}

type BillHeader = {
  businessName: string;
  outlet: {
    name: string;
    addressLine?: string | null;
    city?: string | null;
    phone?: string | null;
    gstin?: string | null;
    fssaiNo?: string | null;
  };
  footer?: string;
  /** printed before: says so, so one bill can't be used twice */
  copy?: boolean;
};

export function billHtml(order: Order, header: BillHeader) {
  const o = header.outlet;
  const items = order.items.filter((i) => i.status !== 'CANCELLED');
  const when = new Date(order.invoice?.issuedAt ?? order.openedAt).toLocaleString('en-IN', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const lines = items
    .map((i) => {
      const name = `${esc(i.itemName)}${i.variantName ? ` (${esc(i.variantName)})` : ''}`;
      const mods = i.modifiers.length
        ? `<div class="note">+ ${i.modifiers.map((m) => esc(m.name)).join(', ')}</div>`
        : '';
      const unit = Number(i.unitPrice) + Number(i.modifiersTotal);
      return `<tr><td>${name}${mods}</td><td class="n">${Number(i.quantity)}</td><td class="n">${amount(unit)}</td><td class="n">${amount(unit * Number(i.quantity))}</td></tr>`;
    })
    .join('');

  const taxes = (order.invoice?.taxLines ?? [])
    .map(
      (t) =>
        `<div class="row"><span>${esc(t.taxName)} ${Number(t.rate)}%</span><span>${amount(t.taxAmount)}</span></div>`,
    )
    .join('');

  const payments = order.payments
    .map(
      (p) =>
        `<div class="row"><span>${esc(PAYMENT_METHODS[p.method])}</span><span>${amount(p.amount)}</span></div>`,
    )
    .join('');

  return `
    <h1>${esc(header.businessName)}</h1>
    <div class="c muted">${esc(o.name)}${o.addressLine ? `<br>${esc(o.addressLine)}` : ''}${o.city ? `, ${esc(o.city)}` : ''}</div>
    ${o.phone ? `<div class="c muted">Ph ${esc(o.phone)}</div>` : ''}
    ${o.gstin ? `<div class="c muted">GSTIN ${esc(o.gstin)}</div>` : ''}
    ${o.fssaiNo ? `<div class="c muted">FSSAI ${esc(o.fssaiNo)}</div>` : ''}
    <hr>
    <div class="c"><b>${!order.invoice ? 'ESTIMATE' : o.gstin ? 'TAX INVOICE' : 'BILL'}</b>${header.copy ? '<br>DUPLICATE COPY' : ''}</div>
    ${order.invoice ? `<div class="row"><span>Bill no</span><span>${esc(order.invoice.invoiceNo)}</span></div>` : ''}
    <div class="row"><span>Date</span><span>${esc(when)}</span></div>
    <div class="row"><span>Order #${esc(order.orderNo)}</span><span>${order.table ? `Table ${esc(order.table.name)}` : esc(ORDER_TYPES[order.type])}</span></div>
    ${order.customerName || order.customerPhone ? `<div class="row"><span>Customer</span><span>${esc(order.customerName ?? '')} ${esc(order.customerPhone ?? '')}</span></div>` : ''}
    ${order.invoice?.customerGstin ? `<div class="row"><span>GSTIN</span><span>${esc(order.invoice.customerGstin)}</span></div>` : ''}
    <hr>
    <table>
      <tr><td><b>Item</b></td><td class="n"><b>Qty</b></td><td class="n"><b>Rate</b></td><td class="n"><b>Amt</b></td></tr>
      ${lines}
    </table>
    <hr>
    <div class="row"><span>Subtotal</span><span>${amount(order.subtotal)}</span></div>
    ${Number(order.discountTotal) ? `<div class="row"><span>Discount</span><span>-${amount(order.discountTotal)}</span></div>` : ''}
    ${Number(order.serviceCharge) ? `<div class="row"><span>Service charge</span><span>${amount(order.serviceCharge)}</span></div>` : ''}
    ${taxes}
    ${Number(order.roundOff) ? `<div class="row"><span>Round off</span><span>${amount(order.roundOff)}</span></div>` : ''}
    <hr>
    <div class="row big"><span>TOTAL</span><span>₹${amount(order.grandTotal)}</span></div>
    ${order.status === 'CHARGED' ? '<hr><div class="c">Charged to hotel guest account — no payment collected here</div>' : ''}
    ${payments ? `<hr>${payments}` : ''}
    <hr>
    <div class="c muted">${esc(header.footer ?? '')}</div>
  `;
}

export function kotHtml(kot: Kot) {
  const when = new Date(kot.createdAt).toLocaleTimeString('en-IN', { timeStyle: 'short' });
  const rows = kot.items
    .map((i) => {
      const name = `${esc(i.itemName)}${i.variantName ? ` (${esc(i.variantName)})` : ''}`;
      const extra = [
        i.modifiers.length ? `+ ${i.modifiers.map((m) => esc(m.name)).join(', ')}` : '',
        i.notes ? `* ${esc(i.notes)}` : '',
      ]
        .filter(Boolean)
        .map((t) => `<div class="note">${t}</div>`)
        .join('');
      return `<tr><td class="n" style="text-align:left;padding:0 8px 0 0"><b>${Number(i.quantity)}</b></td><td>${name}${extra}</td></tr>`;
    })
    .join('');

  return `
    <h1>KOT #${esc(kot.kotNo)}</h1>
    ${kot.station ? `<div class="c">${esc(kot.station.name)}</div>` : ''}
    <hr>
    <div class="row big"><span>${kot.order.table ? `Table ${esc(kot.order.table.name)}` : esc(ORDER_TYPES[kot.order.type])}</span><span>#${esc(kot.order.orderNo)}</span></div>
    <div class="muted">${esc(when)}</div>
    ${kot.order.notes ? `<div><b>Note: ${esc(kot.order.notes)}</b></div>` : ''}
    <hr>
    <table class="kot">${rows}</table>
    <hr>
  `;
}

/** For the kitchen: stop making these. */
export function cancelHtml(order: Order, items: OrderItem[], reason: string) {
  const when = new Date().toLocaleTimeString('en-IN', { timeStyle: 'short' });
  const rows = items
    .map((i) => {
      const kot = order.kots.find((k) => k.id === i.kotId);
      const extra = [
        i.modifiers.length ? `+ ${i.modifiers.map((m) => esc(m.name)).join(', ')}` : '',
        i.notes ? `* ${esc(i.notes)}` : '',
        kot ? `KOT #${esc(kot.kotNo)}` : '',
      ]
        .filter(Boolean)
        .map((t) => `<div class="note">${t}</div>`)
        .join('');
      return `<tr><td class="n" style="text-align:left;padding:0 8px 0 0"><b>${Number(i.quantity)}</b></td><td><s>${esc(i.itemName)}${i.variantName ? ` (${esc(i.variantName)})` : ''}</s>${extra}</td></tr>`;
    })
    .join('');

  return `
    <h1>*** CANCEL ***</h1>
    <hr>
    <div class="row big"><span>${order.table ? `Table ${esc(order.table.name)}` : esc(ORDER_TYPES[order.type])}</span><span>#${esc(order.orderNo)}</span></div>
    <div class="muted">${esc(when)}</div>
    <hr>
    <table class="kot">${rows}</table>
    <hr>
    <div>Reason: ${esc(reason)}</div>
  `;
}
