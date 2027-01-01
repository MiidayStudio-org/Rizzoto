import type { FoodType } from './business';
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
  outlet: { name: string; priceIncludesTax: boolean; serviceChargePercent: number };
  table: { name: string };
  /** false while the restaurant has paused QR orders */
  accepting: boolean;
  categories: { id: string; name: string }[];
  items: PosItem[];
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

/** A guest paid online. With a problem, the money is not on any bill yet. */
export type OnlinePaymentNotice = {
  id: string;
  table: { name: string };
  amount: number;
  /** paid with Razorpay test keys: no real money */
  test: boolean;
  problem: string | null;
  reference: string | null;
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
    due: number;
    paid: boolean;
    /** the restaurant takes payments from the phone */
    online: boolean;
  } | null;
};
