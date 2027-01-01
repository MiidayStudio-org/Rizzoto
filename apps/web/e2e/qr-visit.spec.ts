/*
 * YEH FILE KYA KARTI HAI: Browser test: guest waiter bulata hai, bill dekhta hai aur staff ko paisa
 *   deta hai. Koi apna function nahi hai.
 */

import { expect, test } from '@playwright/test';
import { setUp } from './qr-setup';

// The rest of a guest's visit: a photo on the menu, calling a waiter and asking
// for the bill, which the phone shows but never charges.
test('a guest calls the waiter, sees the bill and pays the staff', async ({ page, browser }) => {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await setUp(page);

  // a photo for the dish
  await page.goto('/dashboard/menu');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 1000;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#e8b04b';
    c.fillRect(0, 0, 1600, 1000);
    c.fillStyle = '#8a4b12';
    c.beginPath();
    c.ellipse(800, 500, 420, 260, -0.3, 0, 7);
    c.fill();
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByText('Masala Dosa').first().click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Photo').setInputFiles({
    name: 'dosa.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(editor.getByRole('button', { name: 'Remove photo' })).toBeVisible();
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Item saved')).toBeVisible();

  const { request } = page;
  const [outlet] = await (await request.get('/api/outlets')).json();
  const [code] = await (await request.post(`/api/outlets/${outlet.id}/qr-codes`)).json();
  await page.goto('/pos');

  const phone = await browser.newContext({
    viewport: { width: 390, height: 800 },
    hasTouch: true,
    isMobile: true,
  });
  const guest = await phone.newPage();
  const url = new URL(code.url);
  await guest.goto(url.pathname + url.search);
  const photo = guest.getByRole('button', { name: 'Photo of Masala Dosa' }).locator('img');
  await expect.poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(640);

  // the waiter is called and answers from the banner
  await guest.getByRole('button', { name: 'Call waiter' }).click();
  await expect(guest.getByRole('button', { name: 'Calling…' })).toBeDisabled();
  const calling = page.getByRole('alert').filter({ hasText: 'Table T1 is calling a waiter' });
  await expect(calling).toBeVisible();
  await calling.getByRole('button', { name: 'Going now' }).click();
  await expect(calling).toBeHidden();
  await expect(guest.getByRole('button', { name: 'Someone is coming' })).toBeVisible();

  await guest.getByRole('button', { name: 'Add Masala Dosa' }).click();
  await guest.getByRole('button', { name: /1 item/ }).click();
  await guest.getByRole('button', { name: /^Send order/ }).click();
  await page.getByRole('button', { name: 'See order' }).click();
  await page.getByRole('button', { name: /^Accept/ }).click();
  await expect(guest.getByText('Order confirmed')).toBeVisible();

  // the bill is asked for, printed on the POS and shows on the phone
  await guest.getByRole('button', { name: 'Ask for the bill' }).click();
  const wants = page.getByRole('alert').filter({ hasText: 'Table T1 wants the bill' });
  await wants.getByRole('button', { name: 'Bill is coming' }).click();
  await expect(guest.getByRole('button', { name: 'Bill is coming' })).toBeVisible();
  await expect(guest.getByRole('region', { name: 'Your bill' })).toHaveCount(0);
  await page.getByRole('button', { name: /^Table T1, / }).click();
  await page.getByRole('button', { name: 'Bill', exact: true }).click();
  const bill = guest.getByRole('region', { name: 'Your bill' });
  await expect(bill).toContainText('₹105');

  await expect(bill).toContainText('Please pay the staff');
  await expect(bill.getByRole('button')).toHaveCount(0);

  // staff take the money their own way and record it
  const [order] = await (await request.get(`/api/orders/active?outletId=${outlet.id}`)).json();
  const paid = await request.post(`/api/orders/${order.id}/payments`, {
    data: { payments: [{ method: 'CASH', amount: 105 }] },
  });
  expect(paid.ok()).toBeTruthy();
  await expect(bill).toContainText('Payment received');
  await page.goto('/pos');
  await expect(page.getByRole('button', { name: 'Table T1, free' })).toBeVisible();
  await phone.close();
});
