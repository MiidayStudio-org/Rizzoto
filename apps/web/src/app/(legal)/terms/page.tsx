/*
 * YEH FILE KYA KARTI HAI: Terms (shartein) ka page.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - Page: shartein dikhata hai
 */

import { COMPANY } from '@/lib/company';

export const metadata = { title: 'Terms' };

export default function Page() {
  return (
    <>
      <h1>Terms</h1>
      <p>Last updated {COMPANY.updated}</p>
      <p>
        Rizzoto is billing software for restaurants and hotels, run by {COMPANY.legalName}. By
        creating a business on Rizzoto you agree to these terms.
      </p>
      <h2>Your account</h2>
      <p>
        Keep your password and staff PINs private. You are responsible for what is done with your
        account and for the access you give your staff.
      </p>
      <h2>Your business, your records</h2>
      <p>
        Your sales, menu and customer records belong to you. You decide your prices, taxes and
        charges, and you are responsible for your GST registration, returns and other legal duties.
        Check the tax settings and reports with your accountant.
      </p>
      <h2>Payments from your guests</h2>
      <p>
        Rizzoto only records how a bill was paid. It does not collect, hold or transfer your guests’
        money.
      </p>
      <h2>Fair use</h2>
      <p>
        Do not use Rizzoto for anything unlawful, to hide sales, or to try to reach another
        business’s data.
      </p>
      <h2>Availability</h2>
      <p>
        We work to keep Rizzoto running but cannot promise it will never stop or lose data. Download
        your reports regularly and keep your own copies of records the law asks you to keep.
      </p>
      <h2>Ending</h2>
      <p>
        You can stop using Rizzoto at any time. Write to {COMPANY.email} to close your account. We
        may suspend an account that breaks these terms.
      </p>
      <h2>Law</h2>
      <p>These terms are governed by the laws of India.</p>
    </>
  );
}
