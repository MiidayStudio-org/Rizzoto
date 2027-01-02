/*
 * YEH FILE KYA KARTI HAI: Browser tests: service charge hatana, bill baantna, table jodna, bill ka
 *   link, WhatsApp par Send, station ke printer, Hindi, Excel se menu aur reports.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - prints: ab tak print hui parchiyan deta hai
 * - dialog: khula hua popup dhoondhta hai
 * - menu: order ke ⋯ menu se ek kaam chunta hai
 * - openPos: cafe banakar POS kholta hai, 10% service charge ke saath
 * - addDosa: order mein Masala Dosa jodta hai
 */

import http from 'node:http';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { setUp } from './qr-setup';

type Print = { kind: string; html: string; station?: string };
const prints = (page: Page) =>
  page.evaluate(() => (window as unknown as { prints: Print[] }).prints);
const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]').last();
const addDosa = (page: Page) =>
  page
    .getByRole('button', { name: /Masala Dosa/ })
    .first()
    .click();
async function menu(page: Page, name: string) {
  await page.getByRole('button', { name: 'More', exact: true }).first().click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function openPos(page: Page) {
  await page.addInitScript(() => {
    const list: unknown[] = [];
    Object.assign(window, {
      prints: list,
      rizzotoDesktop: {
        print: async (html: string, kind: string, station?: string) =>
          void list.push({ html, kind, station }),
      },
    });
  });
  await setUp(page);
  const [outlet] = await (await page.request.get('/api/outlets')).json();
  const saved = await page.request.patch(`/api/outlets/${outlet.id}`, {
    data: { settings: { serviceChargePercent: 10, billPaper: 58 } },
  });
  expect(saved.ok()).toBeTruthy();
  await page.goto('/pos');
  await expect(page.getByText(/Shift open since/)).toBeVisible();
  return outlet.id as string;
}

test('service charge comes off a printed bill, and reprints are marked', async ({ page }) => {
  await openPos(page);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await addDosa(page);
  // 100 + 10 service + 5% GST on both = 115.50
  await expect(page.getByText('₹116').last()).toBeVisible();
  await page.getByRole('button', { name: 'Bill', exact: true }).click();
  const bills = async () => (await prints(page)).filter((p) => p.kind === 'bill');
  await expect.poll(async () => (await bills()).length).toBe(1);
  const first = (await bills())[0].html;
  expect(first).toContain('Service charge');
  expect(first).toContain('size: 58mm');
  // this café has no GSTIN
  expect(first).not.toContain('TAX INVOICE');

  await menu(page, 'Remove service charge');
  await expect.poll(async () => (await bills()).length).toBe(2);
  const second = (await bills())[1].html;
  expect(second).not.toContain('Service charge');
  expect(second).not.toContain('DUPLICATE');
  await expect(page.getByText('₹105').last()).toBeVisible();

  await menu(page, 'Reprint bill');
  await expect.poll(async () => (await bills()).length).toBe(3);
  expect((await bills())[2].html).toContain('DUPLICATE COPY');

  // the guest's copy on WhatsApp
  await menu(page, 'Send on WhatsApp');
  await dialog(page)
    .getByLabel(/mobile number/)
    .fill('9876512345');
  const href = await dialog(page)
    .getByRole('link', { name: /Open WhatsApp/ })
    .getAttribute('href');
  expect(href).toContain('wa.me/919876512345');
  const url = decodeURIComponent(href!).match(/https?:\/\/\S+\/bill\?c=\S+/)![0];
  const guest = await page.context().browser()!.newPage();
  await guest.goto(new URL(url).pathname + new URL(url).search);
  await expect(guest.getByText('Masala Dosa')).toBeVisible();
  await expect(guest.getByText('₹105').last()).toBeVisible();
  await guest.screenshot({ path: 'test-results/shared-bill.png' });
  await guest.goto('/bill?c=wrong');
  await expect(guest.getByText('This bill link no longer works')).toBeVisible();
  await guest.close();

  await page.goto('/dashboard/reports');
  await page.getByRole('tab', { name: 'Day summary' }).click();
  await page.getByText('Bills printed again').click();
  await expect(page.getByRole('listitem').getByText(/QR Owner/)).toBeVisible();
  await page.screenshot({ path: 'test-results/day-summary.png', fullPage: true });
});

test('staff send a bill on WhatsApp from the POS', async ({ page }) => {
  // the API must be told to send here: a stand-in, so no real message ever goes
  const url = process.env.WHATSAPP_URL;
  test.skip(!url, 'The API runs without a WhatsApp gateway');
  const calls: { phone: string; link: string }[] = [];
  let answer = { status: 200, body: { ok: true, sent: ['link'], skipped: [] } as object };
  const gateway = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) =>
    gateway.listen(Number(new URL(url!).port), '127.0.0.1', resolve),
  );
  try {
    await openPos(page);
    const bill = async (table: string) => {
      await page.getByRole('button', { name: `Table ${table}, free` }).click();
      await addDosa(page);
      await page.getByRole('button', { name: 'Bill', exact: true }).click();
      await expect
        .poll(async () => (await prints(page)).filter((p) => p.kind === 'bill').length)
        .toBeGreaterThan(0);
    };
    const send = () => dialog(page).getByRole('button', { name: 'Send', exact: true });
    await bill('T1');
    // off until the owner turns it on: only the old way is there
    await menu(page, 'Send on WhatsApp');
    await expect(dialog(page).getByRole('link', { name: /Open WhatsApp/ })).toBeVisible();
    await expect(send()).toBeHidden();

    await page.goto('/dashboard/settings');
    await page.getByRole('button', { name: /\d+ tables/ }).click();
    await dialog(page).getByText('Send bills on WhatsApp').click();
    await page.screenshot({ path: 'test-results/whatsapp-setting.png' });
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Outlet saved')).toBeVisible();

    await page.goto('/pos');
    await page.getByRole('button', { name: /^Table T1/ }).click();
    await menu(page, 'Send on WhatsApp');
    await expect(send()).toBeDisabled();
    await dialog(page)
      .getByLabel(/mobile number/)
      .fill('9876512345');
    answer = { status: 400, body: { ok: false, error: 'not on WhatsApp' } };
    await send().click();
    await expect(dialog(page).getByText(/can take a minute/)).toBeVisible();
    await expect(dialog(page).getByText(/It may not be on WhatsApp/)).toBeVisible();
    await expect(page.getByText(/No internet|offline/i)).toBeHidden();
    await page.screenshot({ path: 'test-results/whatsapp-failed.png' });

    answer = { status: 200, body: { ok: true, sent: ['link'], skipped: [] } };
    await send().dblclick();
    await expect(dialog(page).getByText(/Sent to the number ending 2345/)).toBeVisible();
    await page.screenshot({ path: 'test-results/whatsapp-sent.png' });
    expect(calls).toHaveLength(2);
    expect(calls[1].phone).toBe('919876512345');
    await expect(dialog(page).getByRole('link', { name: /Open WhatsApp/ })).toBeVisible();

    // from the payment popup too: one click makes the bill, without paper
    await page.goto('/pos');
    await page.getByRole('button', { name: 'Table T2, free' }).click();
    await addDosa(page);
    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    await dialog(page).getByRole('button', { name: 'UPI' }).click();
    await page.screenshot({ path: 'test-results/whatsapp-pay-start.png' });
    await dialog(page).getByRole('button', { name: 'Send on WhatsApp' }).click();
    await dialog(page)
      .getByLabel(/mobile number/)
      .fill('9876512346');
    await send().click();
    await expect(dialog(page).getByText(/Sent to the number ending 2346/)).toBeVisible();
    await page.screenshot({ path: 'test-results/whatsapp-pay.png' });
    expect(calls).toHaveLength(3);
    const bills = async () => (await prints(page)).filter((p) => p.kind === 'bill');
    expect(await bills()).toHaveLength(0);
    // its first print is the bill itself, not a copy
    await dialog(page).getByRole('button', { name: 'Complete' }).click();
    await expect.poll(async () => (await bills()).length).toBe(1);
    expect((await bills())[0].html).not.toMatch(/duplicate|copy/i);
    await expect(page.getByRole('button', { name: 'Table T2, free' })).toBeVisible();

    await page.goto('/dashboard/activity');
    await expect(
      page.getByText(/sent bill .* on WhatsApp to the number ending 2345/),
    ).toBeVisible();
  } finally {
    gateway.closeAllConnections();
    gateway.close();
  }
});

test('service charge comes off an open order without internet too', async ({ page, context }) => {
  const outletId = await openPos(page);
  const device = await page.request.post('/api/devices', { data: { outletId, name: 'Counter' } });
  expect(device.ok()).toBeTruthy();
  const ready = page.waitForResponse((r) => r.url().includes('/api/devices/me') && r.ok());
  await page.reload();
  await ready;
  await expect(page.getByText(/Shift open since/)).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await addDosa(page);
  await expect(page.getByText('₹116').last()).toBeVisible();
  await menu(page, 'Remove service charge');
  await expect(page.getByText('₹105').last()).toBeVisible();
  await page.getByRole('button', { name: 'Bill', exact: true }).click();
  await expect.poll(async () => (await prints(page)).some((p) => p.kind === 'bill')).toBe(true);
  await context.setOffline(false);
  await expect(page.getByText(/waiting|Syncing/)).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('not synced')).toBeHidden();
  const [order] = await (await page.request.get(`/api/orders/active?outletId=${outletId}`)).json();
  expect(order.serviceChargeWaived).toBe(true);
  expect(Number(order.grandTotal)).toBe(105);
});

test('a bill splits by dish and equally, and tables join', async ({ page }) => {
  await openPos(page);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await addDosa(page);
  await addDosa(page);
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText(/KOT #.* sent/).first()).toBeVisible();

  await menu(page, 'Split bill');
  await dialog(page).getByRole('tab', { name: 'By dish' }).click();
  await dialog(page).getByRole('button', { name: 'More Masala Dosa' }).click();
  await page.screenshot({ path: 'test-results/split.png' });
  await dialog(page).getByRole('button', { name: 'Make new bill' }).click();
  await expect(page.getByText(/New bill: order/)).toBeVisible();
  await expect(page.getByText('₹116').last()).toBeVisible();

  // two people share the new bill
  await menu(page, 'Split bill');
  await dialog(page).getByRole('button', { name: 'Take 2 payments' }).click();
  await expect(dialog(page).getByLabel('Amount')).toHaveCount(2);
  await dialog(page).getByRole('button', { name: 'Complete' }).click();
  await expect(page.getByRole('button', { name: 'Table T2, free' })).toBeVisible();
  expect((await prints(page)).filter((p) => p.kind === 'kot')).toHaveLength(1);

  await page.getByRole('button', { name: 'Table T2, free' }).click();
  await addDosa(page);
  await menu(page, 'Join another table');
  await dialog(page)
    .getByRole('button', { name: /Table T1/ })
    .click();
  await expect(page.getByText('Table T1 is on this bill now')).toBeVisible();
  await expect(page.getByText('₹231').last()).toBeVisible();
  await page.getByRole('button', { name: 'Back to tables' }).click();
  await expect(page.getByRole('button', { name: 'Table T1, free' })).toBeVisible();
});

test('the till speaks Hindi and goes back to English', async ({ page }) => {
  await openPos(page);
  await page.getByRole('button', { name: 'हिंदी में देखें' }).click();
  await expect(page.getByText('कैश दराज')).toBeVisible();
  await page.reload();
  await expect(page.getByText('कैश दराज')).toBeVisible();
  await page.getByRole('button', { name: /T1/ }).first().click();
  await addDosa(page);
  await expect(page.getByRole('button', { name: 'KOT भेजें' })).toBeVisible();
  await page.screenshot({ path: 'test-results/hindi.png' });
  await page.getByRole('button', { name: 'बिल', exact: true }).click();
  // paper stays English
  await expect
    .poll(async () => (await prints(page)).find((p) => p.kind === 'bill')?.html ?? '')
    .toContain('Service charge');
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByText('Cash drawer')).toBeVisible();
});

test('a menu comes in from Excel, and a customer can be deleted', async ({ page }) => {
  await openPos(page);
  await page.goto('/dashboard/menu');
  await page.getByRole('button', { name: 'Import menu' }).click();
  await dialog(page).getByLabel('Menu file').setInputFiles(path.join(__dirname, 'menu.xlsx'));
  await expect(dialog(page).getByText('Chicken, butter')).toBeVisible();
  await expect(dialog(page).getByText('₹1340.5')).toBeVisible();
  await page.screenshot({ path: 'test-results/import.png' });
  await dialog(page).getByRole('button', { name: 'Add 2 dishes' }).click();
  await expect(page.getByText('2 dishes added')).toBeVisible();
  await expect(page.getByText('पनीर टिक्का', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Import menu' }).click();
  await dialog(page)
    .getByLabel('Menu file')
    .setInputFiles({
      name: 'bad.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Category,Name,Price\nMains,Soup,free\n'),
    });
  await expect(dialog(page).getByText(/Soup.*no proper price/)).toBeVisible();
  await expect(dialog(page).getByRole('button', { name: 'Add dishes' })).toBeDisabled();

  await page.request.post('/api/customers', { data: { phone: '9876512399', name: 'Asha Rao' } });
  await page.goto('/dashboard/customers');
  await page.getByText('Asha Rao').click();
  const file = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Their data' }).click();
  expect((await file).suggestedFilename()).toBe('customer-9876512399.json');
  await dialog(page).getByRole('button', { name: 'Delete customer' }).click();
  await dialog(page).getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByText('Customer’s details removed')).toBeVisible();
  await expect(page.getByText('Asha Rao')).toBeHidden();
});
