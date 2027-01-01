/*
 * YEH FILE KYA KARTI HAI: Form ke data ko API ke layak banana.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - cleared: khaali field ko null banata hai, taaki purani value hat jaaye
 */

/**
 * Text fields as the API wants them: an emptied field is sent as null, which
 * removes the saved value. Leaving it out would quietly keep the old one.
 */
export const cleared = <T extends Record<string, string>>(form: T) =>
  Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim() || null]));
