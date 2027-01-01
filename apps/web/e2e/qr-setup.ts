/*
 * YEH FILE KYA KARTI HAI: QR wale tests ki taiyaari.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - setUp: do dish, do table aur khuli shift wala cafe banata hai
 * - signIn: login karta hai; limit lage to dobara koshish
 * - post: API ko data bhejta hai
 */

import { expect, type Page } from '@playwright/test';

const CODE = process.env.E2E_LOGIN_CODE ?? '111111';

/** A new café with two dishes, tables T1 and T2 and an open shift. */
export async function setUp(page: Page) {
  const { request } = page;
  const email = `qr-${Date.now()}@test.dev`;
  // other specs may have used up this minute's sign-ins
  const signIn = (path: string, data: object) =>
    expect(async () => {
      expect((await request.post(path, { data })).status()).toBe(200);
    }).toPass({ intervals: [10_000], timeout: 90_000 });
  await signIn('/api/auth/code', { email });
  await signIn('/api/auth/code/verify', { email, code: CODE });
  const post = async (path: string, data: object = {}) => {
    const res = await request.post(path, { data });
    expect(res.ok(), `${path}: ${await res.text()}`).toBeTruthy();
    return res.json();
  };
  await post('/api/onboarding', {
    ownerName: 'QR Owner',
    phone: '9876500003',
    businessName: 'Scan Cafe',
    businessType: 'CAFE',
    city: 'Indore',
    stateCode: '23',
  });
  const [outlet] = await (await request.get('/api/outlets')).json();
  const taxes = await (await request.get('/api/menu/tax-groups')).json();
  const taxGroupId = taxes.find((t: { name: string }) => t.name === 'GST 5%').id;
  const category = await post('/api/menu/categories', { name: 'Mains' });
  const item = { categoryId: category.id, foodType: 'VEG', taxGroupId };
  await post('/api/menu/items', { ...item, name: 'Masala Dosa', basePrice: 100 });
  await post('/api/menu/items', {
    ...item,
    name: 'Dal Tadka',
    basePrice: 120,
    variants: [
      { name: 'Half', price: 120 },
      { name: 'Full', price: 200 },
    ],
  });
  await post(`/api/outlets/${outlet.id}/tables/bulk`, { prefix: 'T', start: 1, count: 2 });
  await post('/api/shifts', { outletId: outlet.id, openingCash: 500 });
}
