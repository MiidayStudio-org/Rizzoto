/*
 * YEH FILE KYA KARTI HAI: Order types, payment methods aur outlet ki settings (service charge, KOT
 *   print, QR order, discount limit).
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - needsManager: batata hai ki discount outlet ki limit se zyada hai ya nahi, yaani manager chahiye
 *     ya nahi
 * - discountRefusal: limit se zyada discount par dikhane wala message banata hai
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
  billFooter: string;
  /** print the KOT automatically when it is sent */
  printKot: boolean;
  /** guests may order from the QR code on their table */
  qrOrders: boolean;
  /** the most staff may take off a bill without a manager */
  maxDiscountPercent: number;
};

export const DEFAULT_OUTLET_SETTINGS: OutletSettings = {
  serviceChargePercent: 0,
  billFooter: 'Thank you, visit again',
  printKot: true,
  qrOrders: true,
  maxDiscountPercent: 10,
};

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
