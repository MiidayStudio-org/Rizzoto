/*
 * YEH FILE KYA KARTI HAI: Browser tests: order turant screen par dikhe aur peeche se save ho.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - setUp: test ke liye business, outlet aur menu banata hai
 * - signIn: login karta hai; limit lage to dobara koshish
 * - active: server se chal rahe orders laata hai
 * - slowDown: server ko jaan-boojhkar dheema karta hai
 * - total: screen par amount dhoondhta hai
 * - stock: dish ko "khatam" ya "available" karta hai
 */

import { expect, test, type Cookie, type Page } from '@playwright/test';

// The POS must not wait for the server: with every order request held back,
// screens still change at once, and what the server ends up with is right.

const CODE = process.env.E2E_LOGIN_CODE ?? '111111';
const SLOW = 2000;
/** Far less than one slow request, so passing means nothing waited for it. */
const AT_ONCE = { timeout: 1000 };

let cookies: Cookie[] = [];
let outlets = 0;
let itemId = '';

/** One business for the whole file (login codes are rate limited), a new outlet per test. */
async function setUp(page: Page) {
  const { request } = page;
  if (cookies.length) await page.context().addCookies(cookies);
  else {
    const email = `instant-${Date.now()}@test.dev`;
    // other specs may have used up this minute's sign-ins
    const signIn = (path: string, data: object) =>
      expect(async () => {
        expect((await request.post(path, { data })).status()).toBe(200);
      }).toPass({ intervals: [10_000], timeout: 90_000 });
    await signIn('/api/auth/code', { email });
    await signIn('/api/auth/code/verify', { email, code: CODE });
    const signedUp = await request.post('/api/onboarding', {
      data: {
        ownerName: 'Fast Owner',
        phone: '9876500002',
        businessName: 'Fast Cafe',
        businessType: 'CAFE',
        city: 'Indore',
        stateCode: '23',
      },
    });
    expect(signedUp.ok()).toBeTruthy();
    cookies = await page.context().cookies();
  }
  const outlet = await request.post('/api/outlets', {
    data: { name: 'Branch', code: `FAST${++outlets}`, city: 'Indore', stateCode: '23' },
  });
  expect(outlet.ok(), await outlet.text()).toBeTruthy();
  const outletId: string = (await outlet.json()).id;
  await page.addInitScript((id) => {
    window.print = () => {};
    localStorage.setItem('pos.outlet', id);
  }, outletId);
  if (!itemId) {
    const taxes = await (await request.get('/api/menu/tax-groups')).json();
    const category = await (
      await request.post('/api/menu/categories', { data: { name: 'Coffee' } })
    ).json();
    const item = await (
      await request.post('/api/menu/items', {
        data: {
          categoryId: category.id,
          name: 'Filter Coffee',
          foodType: 'VEG',
          basePrice: 100,
          taxGroupId: taxes.find((t: { name: string }) => t.name === 'GST 5%').id,
        },
      })
    ).json();
    itemId = item.id;
  }
  await request.post('/api/shifts', { data: { outletId, openingCash: 500 } });
  await request.post(`/api/outlets/${outletId}/tables/bulk`, {
    data: { prefix: 'T', start: 1, count: 3 },
  });
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: 'Table T1, free' })).toBeVisible();

  const active = async () =>
    (await request.get(`/api/orders/active?outletId=${outletId}`)).json() as Promise<
      { id: string; orderNo: string; grandTotal: string; items: { quantity: string }[] }[]
    >;
  return { outletId, active };
}

const slowDown = (page: Page) =>
  page.route(/\/api\/orders/, async (route) => {
    await new Promise((r) => setTimeout(r, SLOW));
    await route.continue().catch(() => {});
  });

const total = (page: Page, amount: string) =>
  page.getByText(amount, { exact: true }).filter({ visible: true }).first();

test('orders change on screen at once and save in the background', async ({ page }) => {
  const { active } = await setUp(page);
  await slowDown(page);

  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await expect(page.getByText('Table T1')).toBeVisible(AT_ONCE);
  await page.getByRole('button', { name: /Filter Coffee/ }).click();
  await page.getByRole('button', { name: /Filter Coffee/ }).click();
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText('Sending…')).toBeVisible(AT_ONCE);
  await expect(total(page, '₹210')).toBeVisible(AT_ONCE);

  // on to the next table while the first is still being saved
  await page.getByRole('button', { name: 'Tables', exact: true }).click();
  await expect(page.getByRole('button', { name: /Table T1, order/ })).toContainText(
    '₹210',
    AT_ONCE,
  );
  await page.getByRole('button', { name: 'Table T2, free' }).click();
  await page.getByRole('button', { name: /Filter Coffee/ }).click();
  await expect(total(page, '₹105')).toBeVisible(AT_ONCE);

  // no KOT message before the kitchen really has it, and never a doubled total
  await expect(page.getByText(/KOT #/)).toBeHidden();
  await expect(page.getByText(/Table T1 · KOT #1 sent/)).toBeVisible();
  await expect(total(page, '₹105')).toBeVisible();

  // the payment follows the unsaved line and waits for the server
  await page.getByRole('button', { name: /^Pay/ }).click();
  const pay = page.locator('[role="dialog"]').last();
  await expect(pay.getByText('Amount due')).toBeVisible(AT_ONCE);
  await pay.getByRole('button', { name: '₹200', exact: true }).click();
  await pay.getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByText(/Return ₹95 change/)).toBeHidden();
  await expect(page.getByText(/Return ₹95 change/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Table T2, free' })).toBeVisible(AT_ONCE);

  const orders = await active();
  expect(orders).toHaveLength(1);
  expect(Number(orders[0].grandTotal)).toBe(210);
  expect(orders[0].items.map((i) => Number(i.quantity))).toEqual([2]);
});

test('lines the server refuses come back, even after leaving the order', async ({ page }) => {
  const { outletId, active } = await setUp(page);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await expect(page.getByText('#1', { exact: true })).toBeVisible();

  // the kitchen runs out while this screen still offers it
  const stock = (outOfStock: boolean) =>
    page.request.put(`/api/pos/menu/${itemId}/stock`, { data: { outletId, outOfStock } });
  const menu = await (await page.request.get(`/api/pos/menu?outletId=${outletId}`)).json();
  await page.route(/\/api\/pos\/menu/, (route) => route.fulfill({ json: menu }));
  expect((await stock(true)).ok()).toBeTruthy();
  await slowDown(page);

  await page.getByRole('button', { name: /Filter Coffee/ }).click();
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await page.getByRole('button', { name: 'Tables', exact: true }).click();
  await expect(page.getByText('Table T1: KOT not sent')).toBeVisible();
  await expect(page.getByText('Filter Coffee is out of stock')).toBeVisible();
  expect((await active())[0].items).toHaveLength(0);

  // still there to send again
  expect((await stock(false)).ok()).toBeTruthy();
  await page.getByRole('button', { name: /Table T1, order/ }).click();
  await expect(total(page, '₹105')).toBeVisible(AT_ONCE);
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText(/Table T1 · KOT #1 sent/)).toBeVisible();
  expect((await active())[0].items).toHaveLength(1);
});

test('a table someone else just took closes again with a message', async ({ page }) => {
  const { outletId, active } = await setUp(page);
  const floor = await (await page.request.get(`/api/outlets/${outletId}/floor`)).json();
  const tableId = floor.tables.find((t: { name: string }) => t.name === 'T3').id;
  await slowDown(page);
  await page.getByRole('button', { name: 'Table T3, free' }).click();
  await page.request.post('/api/orders', { data: { outletId, type: 'DINE_IN', tableId } });

  await expect(page.getByText('Table T3 was not opened')).toBeVisible();
  await expect(page.getByText(/T3 already has order #1/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Table T3, order 1' })).toBeVisible();
  expect(await active()).toHaveLength(1);
});

test('quick quantity taps are saved as the last one', async ({ page }) => {
  const { active } = await setUp(page);
  await slowDown(page);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await page.getByRole('button', { name: /Filter Coffee/ }).click();
  // opening the payment saves the line without sending it to the kitchen
  await page.getByRole('button', { name: /^Pay/ }).click();
  await page.keyboard.press('Escape');
  for (let i = 0; i < 4; i++)
    await page.getByRole('button', { name: 'More', exact: true }).last().click();
  await expect(total(page, '₹525')).toBeVisible(AT_ONCE);
  await expect(page.getByText('Saving', { exact: true })).toBeHidden({ timeout: 20_000 });
  await expect(total(page, '₹525')).toBeVisible();
  expect((await active())[0].items.map((i) => Number(i.quantity))).toEqual([5]);
});
