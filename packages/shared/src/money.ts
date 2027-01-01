/*
 * YEH FILE KYA KARTI HAI: Paise dikhane aur badalne ke chhote helpers.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - formatMoney: number ko ₹ wale Indian format mein dikhata hai; value na ho to "—" deta hai
 * - toPaise: rupaye ko paise mein badalta hai, taaki jodte waqt galti na ho
 * - toRupees: paise ko rupaye mein badalta hai
 */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

// Prisma sends Decimal columns as strings, so accept both.
export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isFinite(n) ? inr.format(n) : '—';
}

// Work in paise to avoid float drift when adding up bills.
export const toPaise = (rupees: number | string) => Math.round(Number(rupees) * 100);
export const toRupees = (paise: number) => paise / 100;
