/*
 * YEH FILE KYA KARTI HAI: Browser tests: guest QR se order kare aur staff ko Accept karne tak alert
 *   mile.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - notes: kitni notification aayi, ginta hai
 */

import { expect, test } from '@playwright/test';
import { setUp } from './qr-setup';

// A guest orders from their phone; staff who are busy on another screen are
// called until someone answers; the kitchen gets it only after Accept.

test('a guest orders by QR, staff are alerted until they accept', async ({ page, browser }) => {
  await page.addInitScript(() => {
    window.print = () => {};
    // count the notes that really start playing
    const start = OscillatorNode.prototype.start;
    (window as unknown as { notes: number }).notes = 0;
    OscillatorNode.prototype.start = function (...args) {
      (window as unknown as { notes: number }).notes++;
      return start.apply(this, args);
    };
  });
  const notes = () => page.evaluate(() => (window as unknown as { notes: number }).notes);
  await setUp(page);

  // the owner makes the codes
  await page.goto('/dashboard/tables');
  await page.getByRole('button', { name: 'QR code for T2' }).click();
  await expect(page.getByRole('alertdialog').getByTitle('Open what guests see')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'QR codes' }).click();
  const link = page.getByTitle('Open what guests see').first();
  await expect(link).toBeVisible();
  const url = new URL((await link.getAttribute('href'))!);
  await expect(page.getByRole('button', { name: 'Print all 2' })).toBeEnabled();

  // the waiter is in the middle of another table's order
  await page.goto('/pos');
  await page.getByRole('button', { name: 'Table T2, free' }).click();
  await page.getByRole('button', { name: /Masala Dosa/ }).click();

  const phone = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const guest = await phone.newPage();
  await guest.goto(`/t${url.search}`);
  await expect(guest.getByText('Table T1')).toBeVisible();
  await guest.getByRole('button', { name: 'Add Masala Dosa' }).click();
  await guest.getByRole('button', { name: 'One more Masala Dosa' }).click();
  await guest.getByRole('button', { name: 'Add Dal Tadka' }).click();
  await guest.getByRole('button', { name: /^Full/ }).click();
  await guest.getByPlaceholder('Less spicy, no onion…').fill('No onion');
  await guest.getByRole('button', { name: /^Add · / }).click();
  await guest.reload(); // a locked phone must not lose the cart
  await guest.getByRole('button', { name: /3 items/ }).click();
  await guest.getByLabel(/Your name/).fill('Asha');
  // 2 × 100 + 200, and 5% GST
  await guest.getByRole('button', { name: 'Send order · ₹420' }).click();
  await expect(guest.getByText('Waiting for the staff to confirm')).toBeVisible();

  // over the open order, and it keeps ringing
  const alert = page.getByRole('alert').filter({ hasText: 'New QR order · Table T1' });
  await expect(alert).toBeVisible();
  await expect.poll(notes).toBeGreaterThan(5);
  await expect.poll(() => page.title()).toContain('🔔 1 QR order');

  // "in 1 min" is silent but stays on screen; a new order breaks the silence
  await alert.getByRole('button', { name: 'In 1 min' }).click();
  await expect(alert).toBeHidden();
  await expect(page.getByRole('button', { name: '1 QR order' })).toBeVisible();
  const before = await notes();
  await page.waitForTimeout(4500);
  expect(await notes()).toBe(before);
  await guest.getByRole('button', { name: 'Add Masala Dosa' }).click();
  await guest.getByRole('button', { name: /1 item/ }).click();
  await guest.getByRole('button', { name: /^Send order/ }).click();
  const both = page.getByRole('alert').filter({ hasText: '2 QR orders waiting' });
  await expect(both).toBeVisible();

  await both.getByRole('button', { name: 'See order' }).click();
  const requests = page.getByRole('region', { name: 'QR order, table T1' });
  await expect(requests).toHaveCount(2);
  await expect(requests.first()).toContainText('No onion');
  await requests
    .first()
    .getByRole('button', { name: /^Accept/ })
    .click();
  await expect(page.getByText(/Table T1: KOT #1 sent/)).toBeVisible();
  await requests.getByRole('button', { name: 'Reject', exact: true }).click();
  await requests.getByRole('button', { name: 'An item is not available' }).click();
  await requests.getByRole('button', { name: 'Reject order' }).click();
  await expect(requests).toHaveCount(0);

  await expect(guest.getByText('Order confirmed')).toBeVisible();
  await expect(guest.getByText('An item is not available')).toBeVisible();

  // the waiter's own order was left alone, and the guest's is on its table
  await page.goto('/kitchen');
  await expect(page.getByText('Masala Dosa')).toHaveCount(1);
  await expect(page.getByText('Dal Tadka')).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(guest.getByText('Cooking').first()).toBeVisible({ timeout: 30_000 });
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: /^Table T1, / })).not.toHaveAccessibleName(/free/);
  await phone.close();
});

test('the screen where the first codes were made is alerted too', async ({ page }) => {
  await setUp(page);
  await page.goto('/dashboard');
  await page.getByRole('link', { name: 'Tables', exact: true }).click();
  await page.getByRole('button', { name: 'QR code for T1' }).click();
  await expect(page.getByRole('button', { name: 'Print', exact: true })).toBeEnabled();

  const { request } = page;
  const [outlet] = await (await request.get('/api/outlets')).json();
  const [code] = await (await request.post(`/api/outlets/${outlet.id}/qr-codes`)).json();
  const guest = `/api/qr/${new URL(code.url).searchParams.get('c')}`;
  const menu = await (await request.get(guest)).json();
  const dosa = menu.items.find((i: { name: string }) => i.name === 'Masala Dosa');
  const sent = await request.post(`${guest}/orders`, {
    data: {
      id: crypto.randomUUID(),
      guestId: crypto.randomUUID(),
      items: [{ menuItemId: dosa.id, quantity: 1 }],
    },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect(page.getByText('New QR order · Table T1')).toBeVisible({ timeout: 20_000 });
});

test('an unknown code says so', async ({ page }) => {
  await page.goto('/t?c=aaaaaaaaaaaaaaaaaaaaaa');
  await expect(page.getByText(/no longer in use/)).toBeVisible();
});
