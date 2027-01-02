/*
 * YEH FILE KYA KARTI HAI: Website ke pehle page ke dikhne wale hisse: app ki tasveerein aur namoone
 *   ka bill.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Shot: app ki asli tasveer dikhata hai; light aur dark theme ki alag tasveer hai
 * - Phone: phone ke frame mein Shot dikhata hai
 * - Receipt: namoone ka chhapa hua bill dikhata hai
 */

import { calculateBill } from '@pos/shared';
import { cn } from '@/lib/cn';

/** A screen of the app, from public/shots. Only the one for the current theme is downloaded. */
export function Shot({
  name,
  alt,
  size = [1920, 1200],
  className,
}: {
  name: string;
  alt: string;
  size?: [width: number, height: number];
  className?: string;
}) {
  const [width, height] = size;
  return (
    <>
      <img
        src={`/shots/${name}-light.webp`}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        className={cn('block h-auto w-full dark:hidden', className)}
      />
      <img
        src={`/shots/${name}-dark.webp`}
        alt={alt}
        width={width}
        height={height}
        loading="lazy"
        className={cn('hidden h-auto w-full dark:block', className)}
      />
    </>
  );
}

export function Phone({ name, alt }: { name: string; alt: string }) {
  return (
    <div className="mx-auto w-full max-w-[290px] overflow-hidden rounded-[36px] border-[7px] border-ink bg-ink dark:border-line-strong">
      <Shot size={[780, 1560]} name={name} alt={alt} className="rounded-[28px]" />
    </div>
  );
}

// the same order as Table T4 in the screenshots
const GST = [
  { name: 'CGST', rate: 2.5 },
  { name: 'SGST', rate: 2.5 },
];
const LINES = [
  { key: 'Paneer Tikka (Full)', quantity: 1, unitPrice: 280, taxes: GST },
  { key: 'Dal Makhani (Full)', quantity: 2, unitPrice: 220, taxes: GST },
  { key: 'Butter Naan', quantity: 4, unitPrice: 50, taxes: GST },
  { key: 'Chicken Biryani (Half)', quantity: 1, unitPrice: 210, taxes: GST },
];

export function Receipt({ className }: { className?: string }) {
  const bill = calculateBill({ lines: LINES });
  const row = 'flex justify-between gap-3';
  return (
    <div className={cn('drop-shadow-xl', className)}>
      {/* paper stays white in the dark theme too */}
      <div className="receipt tabular bg-white px-5 pt-6 pb-9 font-mono text-[11.5px] leading-relaxed text-[#1b1b19]">
        <p className="text-center font-sans text-[15px] font-semibold">Chowk Kitchen</p>
        <p className="text-center">Indore</p>
        <p className={cn(row, 'mt-3 border-y border-dashed border-[#a5a29a] py-1.5')}>
          <span>Table T4</span>
          <span>4 guests</span>
        </p>
        <ul className="mt-2 space-y-1">
          {bill.lines.map((line, i) => (
            <li key={line.key} className={row}>
              <span>
                {LINES[i].quantity} × {line.key}
              </span>
              <span>{line.gross.toFixed(2)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-2 border-t border-dashed border-[#a5a29a] pt-2">
          <p className={row}>
            <span>Subtotal</span>
            <span>{bill.subtotal.toFixed(2)}</span>
          </p>
          {bill.taxSummary.map((tax) => (
            <p key={tax.name} className={row}>
              <span>
                {tax.name} {tax.rate}%
              </span>
              <span>{tax.amount.toFixed(2)}</span>
            </p>
          ))}
          <p className={row}>
            <span>Round off</span>
            <span>{bill.roundOff.toFixed(2)}</span>
          </p>
        </div>
        <p
          className={cn(
            row,
            'mt-2 border-t border-dashed border-[#a5a29a] pt-2 font-sans text-base font-semibold',
          )}
        >
          <span>Total</span>
          <span>₹{bill.total.toLocaleString('en-IN')}</span>
        </p>
      </div>
    </div>
  );
}
