/*
 * YEH FILE KYA KARTI HAI: QR order ke types: guest ka menu, uska order, waiter call aur staff ko
 *   dikhne wali requests. Koi function nahi hai.
 */

import type { FoodType } from './business';
import type { OrderType } from './orders';
import type { PosItem } from './pos-types';

/** One line a guest asked for, as the server priced it. */
export type QrLine = {
  id: string;
  menuItemId: string;
  variantId?: string;
  modifierOptionIds: string[];
  quantity: number;
  notes?: string;
  name: string;
  variantName?: string;
  addOns: string[];
  foodType: FoodType;
  /** for one, with add-ons, as shown on the menu */
  price: number;
};

/** A guest's order waiting for staff. */
export type QrRequest = {
  id: string;
  table: { id: string; name: string };
  guestName: string | null;
  lines: QrLine[];
  createdAt: string;
};

/** What the guest's phone loads after scanning. */
export type QrMenu = {
  outlet: {
    name: string;
    priceIncludesTax: boolean;
    serviceChargePercent: number;
    serviceChargeTaxed: boolean;
  };
  table: { name: string };
  /** false while the restaurant has paused QR orders */
  accepting: boolean;
  categories: { id: string; name: string }[];
  items: PosItem[];
};

/** How sending a bill on WhatsApp went. UNKNOWN: no clear answer, it may have gone. */
export type BillMessage = {
  status: 'SENDING' | 'SENT' | 'FAILED' | 'UNKNOWN';
  /** last four digits of the number */
  to: string;
  error: string | null;
  at: string;
};

/** A bill opened from the link sent to the guest. */
export type SharedBill = {
  business: string;
  outlet: {
    name: string;
    addressLine: string | null;
    city: string | null;
    phone: string | null;
    gstin: string | null;
    fssaiNo: string | null;
  };
  footer: string;
  invoiceNo: string;
  issuedAt: string;
  customerGstin: string | null;
  orderNo: string;
  type: OrderType;
  table: string | null;
  lines: {
    name: string;
    variantName: string | null;
    addOns: string[];
    quantity: number;
    total: number;
  }[];
  subtotal: number;
  discount: number;
  serviceCharge: number;
  taxes: { name: string; rate: number; amount: number }[];
  roundOff: number;
  total: number;
  paid: boolean;
};

export type QrOrderState = {
  id: string;
  /** EXPIRED: nobody answered in time */
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED';
  reason: string | null;
  createdAt: string;
  /** the table's order has been paid or closed */
  closed: boolean;
  lines: {
    name: string;
    variantName?: string;
    quantity: number;
    status: 'PENDING' | 'SENT' | 'PREPARING' | 'READY' | 'SERVED' | 'CANCELLED';
  }[];
};

export type TableCallKind = 'WAITER' | 'BILL';

/** A guest asked for someone to come to the table. */
export type TableCallNotice = {
  id: string;
  kind: TableCallKind;
  table: { id: string; name: string };
  createdAt: string;
};

/** What the guest's phone keeps up to date besides its orders. */
export type QrVisit = {
  calls: Partial<Record<TableCallKind, 'WAITING' | 'SEEN'>>;
  /** the printed bill, for phones that ordered here or whose bill request staff answered */
  bill: {
    number: string;
    lines: { name: string; variantName: string | null; quantity: number; total: number }[];
    subtotal: number;
    discount: number;
    serviceCharge: number;
    tax: number;
    roundOff: number;
    total: number;
    paid: boolean;
  } | null;
};
