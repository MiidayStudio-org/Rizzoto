/*
 * YEH FILE KYA KARTI HAI: Bill ka poora hisaab yahin hota hai: subtotal, discount, GST, service
 *   charge, round off aur total. Server, POS aur desktop hub teeno isi ko use karte hain, isliye
 *   total har jagah same aata hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - paise: rupaye ko paise mein badalta hai, taaki point wale numbers ki galti na ho
 * - rupees: paise ko wapas rupaye mein badalta hai
 * - allocate: ek amount (jaise discount) ko items mein unke hisse ke hisaab se baantta hai, aur jod
 *     hamesha poora rakhta hai
 * - calculateBill: items, discount, tax aur service charge lekar poora bill aur har line ka hisaab
 *     nikaalta hai
 */

// Bill maths shared by the POS screen and the API, so the total the cashier
// sees is exactly the total that gets saved. Everything runs in paise.

export type TaxRate = { name: string; rate: number };

export type BillLineInput = {
  key: string;
  unitPrice: number;
  /** add-ons per unit, in rupees */
  modifiersTotal?: number;
  quantity: number;
  taxes: TaxRate[];
};

export type BillDiscount = { type: 'PERCENT' | 'FLAT'; value: number } | null;

export type BillInput = {
  lines: BillLineInput[];
  discount?: BillDiscount;
  serviceChargePercent?: number;
  /** GST is due on the service charge too, at the rates of the dishes it is charged on */
  serviceChargeTaxed?: boolean;
  priceIncludesTax?: boolean;
};

export type BillLine = {
  key: string;
  gross: number;
  discount: number;
  taxable: number;
  tax: number;
  taxes: { name: string; rate: number; amount: number }[];
  total: number;
};

export type Bill = {
  lines: BillLine[];
  subtotal: number;
  discount: number;
  serviceCharge: number;
  tax: number;
  roundOff: number;
  total: number;
  taxSummary: { name: string; rate: number; taxable: number; amount: number }[];
};

const paise = (rupees: number) => Math.round(rupees * 100);
const rupees = (p: number) => Math.round(p) / 100;

/** Split `amount` across `weights` so the parts always add back to `amount`. */
function allocate(amount: number, weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total || !amount) return weights.map(() => 0);

  const parts = weights.map((w) => Math.floor((amount * w) / total));
  let left = amount - parts.reduce((a, b) => a + b, 0);
  // hand out the leftover paise to the biggest lines first
  const order = weights.map((w, i) => [w, i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) parts[order[i][1]]++;
  return parts;
}

export function calculateBill(input: BillInput): Bill {
  const gross = input.lines.map((line) =>
    Math.round(paise(line.unitPrice + (line.modifiersTotal ?? 0)) * line.quantity),
  );
  const subtotal = gross.reduce((a, b) => a + b, 0);

  let discount = 0;
  if (input.discount && input.discount.value > 0) {
    discount =
      input.discount.type === 'PERCENT'
        ? Math.round((subtotal * Math.min(input.discount.value, 100)) / 100)
        : Math.min(paise(input.discount.value), subtotal);
  }
  const lineDiscounts = allocate(discount, gross);

  const lines = input.lines.map((line, i) => {
    const net = gross[i] - lineDiscounts[i];
    const totalRate = line.taxes.reduce((sum, t) => sum + t.rate, 0);

    let taxable: number;
    let tax: number;
    if (input.priceIncludesTax) {
      taxable = Math.round(net / (1 + totalRate / 100));
      tax = net - taxable;
    } else {
      taxable = net;
      tax = line.taxes.reduce((sum, t) => sum + Math.round((taxable * t.rate) / 100), 0);
    }

    const parts = allocate(
      tax,
      line.taxes.map((t) => t.rate),
    );
    return {
      key: line.key,
      gross: gross[i],
      discount: lineDiscounts[i],
      taxable,
      tax,
      taxes: line.taxes.map((t, j) => ({ name: t.name, rate: t.rate, amount: parts[j] })),
      total: taxable + tax,
    };
  });

  const taxable = lines.reduce((sum, l) => sum + l.taxable, 0);
  const serviceCharge = Math.round((taxable * (input.serviceChargePercent ?? 0)) / 100);
  const serviceShares = allocate(
    input.serviceChargeTaxed ? serviceCharge : 0,
    lines.map((l) => l.taxable),
  );

  const summary = new Map<
    string,
    { name: string; rate: number; taxable: number; amount: number; service: number }
  >();
  for (const [i, line] of lines.entries()) {
    for (const t of line.taxes) {
      const key = `${t.name}@${t.rate}`;
      const row = summary.get(key) ?? {
        name: t.name,
        rate: t.rate,
        taxable: 0,
        amount: 0,
        service: 0,
      };
      row.taxable += line.taxable;
      row.amount += t.amount;
      row.service += serviceShares[i];
      summary.set(key, row);
    }
  }

  let tax = lines.reduce((sum, l) => sum + l.tax, 0);
  for (const row of summary.values()) {
    const onService = Math.round((row.service * row.rate) / 100);
    row.taxable += row.service;
    row.amount += onService;
    tax += onService;
  }

  const exact = taxable + tax + serviceCharge;
  const total = Math.round(exact / 100) * 100;

  return {
    lines: lines.map((l) => ({
      ...l,
      gross: rupees(l.gross),
      discount: rupees(l.discount),
      taxable: rupees(l.taxable),
      tax: rupees(l.tax),
      taxes: l.taxes.map((t) => ({ ...t, amount: rupees(t.amount) })),
      total: rupees(l.total),
    })),
    subtotal: rupees(subtotal),
    discount: rupees(discount),
    serviceCharge: rupees(serviceCharge),
    tax: rupees(tax),
    roundOff: rupees(total - exact),
    total: rupees(total),
    taxSummary: [...summary.values()].map(({ service: _, ...r }) => ({
      ...r,
      taxable: rupees(r.taxable),
      amount: rupees(r.amount),
    })),
  };
}
