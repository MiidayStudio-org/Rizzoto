/*
 * YEH FILE KYA KARTI HAI: Browser tests: KOT aur cancel parchi sahi print hoti hain, aur mana hua
 *   offline order bachaya ja sakta hai.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - openPos: POS kholta hai aur har print ko yaad rakhta hai
 * - kots: print hui KOT parchiyan deta hai
 * - dialog: khula hua popup dhoondhta hai
 * - addDosa: order mein Masala Dosa jodta hai
 * - payCash: cash payment karta hai
 * - floor: tables ka haal laata hai
 */

import { expect, test, type Page } from '@playwright/test';
import { setUp } from './qr-setup';

// What reaches the kitchen printer, and what staff can do when a till's
// offline work is refused. The desktop app's printer stands in for the
// browser's print dialog so the test can read the paper.

type Print = { kind: string; html: string };

async function openPos(page: Page) {
  await page.addInitScript(() => {
    const prints: unknown[] = [];
    Object.assign(window, {
      prints,
      rizzotoDesktop: {
        print: async (html: string, kind: string) => void prints.push({ html, kind }),
      },
    });
  });
  await setUp(page);
  const [outlet] = await (await page.request.get('/api/outlets')).json();
  const device = await page.request.post('/api/devices', {
    data: { outletId: outlet.id, name: 'Front counter' },
  });
  expect(device.ok()).toBeTruthy();
  const ready = page.waitForResponse((r) => r.url().includes('/api/devices/me') && r.ok());
  await page.goto('/pos');
  await ready;
  await expect(page.getByText(/Shift open since/)).toBeVisible();
  return outlet.id as string;
}

const kots = async (page: Page) =>
  (await page.evaluate(() => (window as unknown as { prints: Print[] }).prints)).filter(
    (p) => p.kind === 'kot',
  );

const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]').last();
const addDosa = (page: Page) =>
  page
    .getByRole('button', { name: /Masala Dosa/ })
    .first()
    .click();

async function payCash(page: Page) {
  await page.getByRole('button', { name: /^Pay/ }).click();
  await dialog(page).getByRole('button', { name: 'Complete' }).click();
}

for (const offline of [false, true]) {
  test(`Bill and Pay print each KOT once, ${offline ? 'offline' : 'online'}`, async ({
    page,
    context,
  }) => {
    await openPos(page);
    await context.setOffline(offline);

    await page.getByRole('button', { name: 'Table T1, free' }).click();
    await addDosa(page);
    await page.getByRole('button', { name: 'Bill', exact: true }).click();
    await expect.poll(async () => (await kots(page)).length).toBe(1);
    await payCash(page);
    await expect(page.getByRole('button', { name: 'Table T1, free' })).toBeVisible();
    expect(await kots(page)).toHaveLength(1);

    // straight to Pay, nothing sent or billed before
    await page.getByRole('button', { name: 'Table T2, free' }).click();
    await addDosa(page);
    await payCash(page);
    await expect(page.getByRole('button', { name: 'Table T2, free' })).toBeVisible();
    const paper = await kots(page);
    expect(paper).toHaveLength(2);
    expect(paper[1].html).toContain('Masala Dosa');

    // replaying the offline work prints nothing again
    await context.setOffline(false);
    await expect(page.getByText(/waiting|Syncing/)).toBeHidden({ timeout: 30_000 });
    await expect(page.getByText('not synced')).toBeHidden();
    expect(await kots(page)).toHaveLength(2);
  });
}

test('with KOT printing off, Bill prints no KOT', async ({ page }) => {
  const outletId = await openPos(page);
  const saved = await page.request.patch(`/api/outlets/${outletId}`, {
    data: { settings: { printKot: false } },
  });
  expect(saved.ok()).toBeTruthy();
  await page.reload();
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await addDosa(page);
  await page.getByRole('button', { name: 'Bill', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { prints: Print[] }).prints.length))
    .toBe(1);
  expect(await kots(page)).toHaveLength(0);
});

test('notes and cancellations reach the kitchen on paper', async ({ page }) => {
  await openPos(page);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await page.getByRole('button', { name: /Add guest/ }).click();
  await dialog(page)
    .getByLabel(/Order note/)
    .fill('Birthday table');
  await dialog(page).getByRole('button', { name: 'Save' }).click();

  await addDosa(page);
  await page.getByRole('button', { name: 'Kitchen note' }).click();
  await dialog(page).getByRole('button', { name: 'Less spicy' }).click();
  await dialog(page).getByRole('button', { name: 'Save note' }).click();
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await expect.poll(async () => (await kots(page)).length).toBe(1);
  const [kot] = await kots(page);
  expect(kot.html).toContain('Less spicy');
  expect(kot.html).toContain('Birthday table');

  // visible without hovering, as on a touch screen
  const cancel = page.getByRole('button', { name: 'Cancel item' });
  await expect(cancel).toBeVisible();
  expect(await cancel.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  await cancel.click();
  await dialog(page).getByRole('textbox').fill('Guest changed mind');
  await dialog(page).getByRole('button').last().click();
  await expect.poll(async () => (await kots(page)).length).toBe(2);
  const slip = (await kots(page))[1];
  expect(slip.html).toContain('CANCEL');
  expect(slip.html).toContain('Masala Dosa');
  expect(slip.html).toContain('Guest changed mind');
});

test('offline work refused because the table was taken can move to another table', async ({
  page,
  context,
  playwright,
  baseURL,
}) => {
  const outletId = await openPos(page);
  const other = await playwright.request.newContext({
    baseURL,
    storageState: await context.storageState(),
  });
  const floor = async () =>
    (await (await other.get(`/api/outlets/${outletId}/floor`)).json()).tables as {
      id: string;
      name: string;
      status: string;
    }[];

  await context.setOffline(true);
  await page.getByRole('button', { name: 'Table T1, free' }).click();
  await addDosa(page);
  await page.getByRole('button', { name: 'Send KOT' }).click();
  await expect(page.getByText(/KOT #D1-K1 sent/)).toBeVisible();

  // someone else opens the same table meanwhile
  const t1 = (await floor()).find((t) => t.name === 'T1')!;
  const taken = await other.post('/api/orders', {
    data: { outletId, type: 'DINE_IN', tableId: t1.id },
  });
  expect(taken.ok()).toBeTruthy();

  await context.setOffline(false);
  await page.getByRole('button', { name: /not synced/ }).click({ timeout: 30_000 });
  const sheet = dialog(page);
  await expect(sheet.getByText(/T1 already has order/)).toBeVisible();
  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-sonner-toast]').getByText(/T1 already/)).toBeVisible();
  await expect(sheet.getByText(/T1 already has order/)).toBeVisible();
  await page.screenshot({ path: 'test-results/not-synced.png' });
  await sheet.getByRole('button', { name: 'Choose another table' }).click();
  await dialog(page).getByRole('button', { name: /T2/ }).click();

  await expect(page.getByText('Order synced')).toBeVisible();
  await expect(page.getByRole('button', { name: /not synced/ })).toBeHidden();
  const active = await (await other.get(`/api/orders/active?outletId=${outletId}`)).json();
  const moved = active.find((o: { orderNo: string }) => o.orderNo === 'D1-1');
  expect(moved.table.name).toBe('T2');
  expect(moved.items).toHaveLength(1);
  expect(moved.kots).toHaveLength(1);
  await other.dispose();
});
