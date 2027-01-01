/*
 * YEH FILE KYA KARTI HAI: Rizzoto chalane wali company ki jaankari. Jab tak yeh poori nahi bhari
 *   jaati, Terms, Privacy aur Support pages band (404) rehte hain aur unka link nahi dikhta.
 *   Koi function nahi hai.
 */

/** Shown to the public. Fill in the real details; the pages stay off until then. */
export const COMPANY = {
  legalName: '',
  address: '',
  email: '',
  phone: '',
  /** when the wording below last changed, like "5 January 2027" */
  updated: '',
};

export const LEGAL_READY = Object.values(COMPANY).every(Boolean);

export const LEGAL_PAGES = [
  { href: '/terms', label: 'Terms' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/support', label: 'Support' },
];
