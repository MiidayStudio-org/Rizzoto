/*
 * YEH FILE KYA KARTI HAI: CSS class ke naam jodne ka helper.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - cn: kai class naam ko ek mein jodta hai
 */

import clsx, { type ClassValue } from 'clsx';

export const cn = (...classes: ClassValue[]) => clsx(classes);
