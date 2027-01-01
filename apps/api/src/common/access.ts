/*
 * YEH FILE KYA KARTI HAI: Outlet ki access ka ek chhota check.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - canAccessOutlet: batata hai ki user is outlet ko dekh sakta hai ya nahi
 */

import type { AuthUser } from '../auth/decorators';

export const canAccessOutlet = (user: AuthUser, outletId: string) =>
  user.outletIds === null || user.outletIds.includes(outletId);
