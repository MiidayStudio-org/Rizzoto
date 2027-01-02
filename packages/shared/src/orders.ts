/*
 * YEH FILE KYA KARTI HAI: Order types, payment methods aur outlet ki settings (service charge, KOT
 *   print, QR order, discount limit, printer ka
 *   paper size).
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - needsManager: batata hai ki discount outlet ki limit se zyada hai ya nahi, yaani manager chahiye
 *     ya nahi
 * - discountRefusal: limit se zyada discount par dikhane wala message banata hai
 * - serviceChargeFor: is order par service charge kitna lagega; guest ne mana kiya ho to 0
 * - outletSettings: saved settings mein jo cheez missing ho, uski default value bhar deta hai
 */

export const ORDER_TYPES = {
  DINE_IN: 'Dine in',
  TAKEAWAY: 'Takeaway',
  DELIVERY: 'Delivery',
  COUNTER: 'Counter',
} as const;

export type OrderType = keyof typeof ORDER_TYPES;

export const PAYMENT_METHODS = {
  CASH: 'Cash',
  UPI: 'UPI',
  CARD: 'Card',
  WALLET: 'Wallet',
  CREDIT: 'On credit',
  OTHER: 'Other',
} as const;

export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export type OutletSettings = {
  serviceChargePercent: number;
  /** add GST on the service charge */
  serviceChargeTaxed: boolean;
  billFooter: string;
  /** print the KOT automatically when it is sent */
  printKot: boolean;
  /** guests may order from the QR code on their table */
  qrOrders: boolean;
  /** staff may send the bill's link to the guest from the POS, over the WhatsApp gateway */
  whatsappBills: boolean;
  /** the most staff may take off a bill without a manager */
  maxDiscountPercent: number;
  /** paper width of the bill and kitchen printers, in mm */
  billPaper: PaperWidth;
  kotPaper: PaperWidth;
};

export type PaperWidth = 80 | 58;

export const DEFAULT_OUTLET_SETTINGS: OutletSettings = {
  serviceChargePercent: 0,
  serviceChargeTaxed: true,
  billFooter: 'Thank you, visit again',
  printKot: true,
  qrOrders: true,
  whatsappBills: false,
  maxDiscountPercent: 10,
  billPaper: 80,
  kotPaper: 80,
};

/** The service charge as calculateBill wants it: dine-in only, and not once a guest declined it. */
export const serviceChargeFor = (
  order: { type: OrderType; serviceChargeWaived?: boolean },
  settings: Partial<OutletSettings>,
) => ({
  serviceChargePercent:
    order.type === 'DINE_IN' && !order.serviceChargeWaived
      ? (settings.serviceChargePercent ?? 0)
      : 0,
  serviceChargeTaxed: settings.serviceChargeTaxed ?? DEFAULT_OUTLET_SETTINGS.serviceChargeTaxed,
});

/** Whether only a manager (someone who may void bills) can give this discount. */
export function needsManager(
  discount: { type: 'PERCENT' | 'FLAT'; value: number },
  subtotal: number,
  settings: Partial<OutletSettings>,
) {
  const limit = settings.maxDiscountPercent ?? DEFAULT_OUTLET_SETTINGS.maxDiscountPercent;
  if (discount.type === 'PERCENT') return discount.value > limit;
  return Math.round(discount.value * 100) > Math.round(subtotal * limit);
}

export const discountRefusal = (settings: Partial<OutletSettings>) =>
  `Ask a manager for more than ${settings.maxDiscountPercent ?? DEFAULT_OUTLET_SETTINGS.maxDiscountPercent}% off`;

export function outletSettings(raw: unknown): OutletSettings {
  const value = raw && typeof raw === 'object' ? (raw as Partial<OutletSettings>) : {};
  return { ...DEFAULT_OUTLET_SETTINGS, ...value };
}
