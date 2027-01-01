/*
 * YEH FILE KYA KARTI HAI: Support page: madad ke liye kahan sampark karein.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Page: email aur phone dikhata hai
 */

import { COMPANY } from '@/lib/company';

export const metadata = { title: 'Support' };

export default function Page() {
  return (
    <>
      <h1>Support</h1>
      <p>
        Email{' '}
        <a className="text-ink underline" href={`mailto:${COMPANY.email}`}>
          {COMPANY.email}
        </a>{' '}
        or call{' '}
        <a className="text-ink underline" href={`tel:${COMPANY.phone.replace(/\s/g, '')}`}>
          {COMPANY.phone}
        </a>
        . Tell us your business code and what you see on the screen. Never send us your password or
        PIN.
      </p>
      <p>
        {COMPANY.legalName}, {COMPANY.address}
      </p>
    </>
  );
}
