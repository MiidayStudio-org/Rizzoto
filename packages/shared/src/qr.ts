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
