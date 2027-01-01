/*
 * YEH FILE KYA KARTI HAI: Privacy policy ka page: kaunsa data rakha jaata hai aur kyun.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Page: privacy policy dikhata hai
 */

import { COMPANY } from '@/lib/company';

export const metadata = { title: 'Privacy' };

export default function Page() {
  return (
    <>
      <h1>Privacy</h1>
      <p>Last updated {COMPANY.updated}</p>
      <h2>What is kept</h2>
      <p>
        For owners and staff: name, email, phone, role, sign-in times and a record of important
        actions. For guests, only what the restaurant or hotel enters: name, phone, address,
        birthday, GSTIN, orders, bills and stays.
      </p>
      <h2>Why</h2>
      <p>
        To run billing, kitchen, reports and sign-in. We do not sell this data or use it for
        advertising.
      </p>
      <h2>Who decides</h2>
      <p>
        Guest records belong to the restaurant or hotel that entered them; we store them on its
        behalf. Guests should ask that business first to see, correct or remove their details, and
        can also write to us.
      </p>
      <h2>Who else handles it</h2>
      <p>
        Our hosting, database and email providers process the data so the service can run. They may
        do so outside India.
      </p>
      <h2>How long</h2>
      <p>
        While the business uses Rizzoto. Bills stay as long as tax law asks, without the guest’s
        name once their details are removed, unless the bill was made out to a GSTIN.
      </p>
      <h2>Cookies</h2>
      <p>
        Only those needed to keep you signed in. This device also keeps a copy of the menu and open
        orders so billing works without internet.
      </p>
      <h2>Questions and complaints</h2>
      <p>
        {COMPANY.legalName}, {COMPANY.address}. Email {COMPANY.email} or call {COMPANY.phone}.
      </p>
    </>
  );
}
