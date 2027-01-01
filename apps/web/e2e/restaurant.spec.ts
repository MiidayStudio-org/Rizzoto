/*
 * YEH FILE KYA KARTI HAI: Browser test: naya restaurant signup se lekar bill aur report tak poora
 *   chale.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - dialog: khula hua popup dhoondhta hai
 */

import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// One long walk through a new restaurant's first day: sign up, set up the menu
// and tables, take an order on the POS, cook it, and see it in reports.
// Needs the API running with DEV_LOGIN_CODE.

const CODE = process.env.E2E_LOGIN_CODE ?? '111111';

test('a new restaurant can sign up, bill an order and see it in reports', async ({ page }) => {
  const email = `e2e-${Date.now()}@test.dev`;

  // receipts print through a hidden iframe; keep headless runs from waiting on it
  await page.addInitScript(() => {
    window.print = () => {};
    HTMLIFrameElement.prototype.focus = () => {};
  });

  await test.step('sign up with an email code', async () => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    // other specs may have used up this minute's sign-ins
    await expect(async () => {
      await page.getByRole('button', { name: 'Continue with email' }).click({ timeout: 1000 });
      await expect(page.getByLabel('Digit 1')).toBeVisible({ timeout: 5000 });
    }).toPass({ intervals: [10_000], timeout: 90_000 });
    await page.getByLabel('Digit 1').fill(CODE);
    await expect(page).toHaveURL(/\/onboarding/);

    await page.getByLabel('Your name').fill('Test Owner');
    await page.getByLabel('Mobile number').fill('9876500000');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Business name').fill('E2E Cafe');
    await page.getByRole('button', { name: 'Cafe', exact: true }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('City').fill('Pune');
    await page.getByLabel('State').selectOption('27');
    await page.getByRole('button', { name: 'Create business' }).click();

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Getting started')).toBeVisible();
  });

  await test.step('build the menu', async () => {
    await page.goto('/dashboard/menu');
    await page.getByRole('button', { name: 'Add category' }).first().click();
    await dialog(page).getByLabel('Name', { exact: true }).fill('Starters');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Category added')).toBeVisible();

    await page.getByRole('button', { name: 'Add item' }).first().click();
    const sheet = dialog(page);
    await sheet.getByLabel('Name', { exact: true }).fill('Paneer Tikka');
    await sheet.getByRole('switch', { name: 'Has portions' }).click();
    const prices = sheet.getByLabel('Price');
    await prices.nth(0).fill('160');
    await prices.nth(1).fill('280');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Item added')).toBeVisible();
    await expect(page.getByText('₹160 – ₹280')).toBeVisible();
  });

  await test.step('set up tables', async () => {
    await page.goto('/dashboard/tables');
    await page.getByRole('button', { name: 'Add tables' }).first().click();
    await dialog(page)
      .getByRole('button', { name: /Add 6 tables/ })
      .click();
    await expect(page.getByText('6 tables added')).toBeVisible();
  });

  await test.step('take a dine-in order and settle it', async () => {
    await page.goto('/pos');
    await page.getByRole('button', { name: 'Open shift' }).click();
    await dialog(page).getByLabel('Cash in drawer').fill('1000');
    await dialog(page).getByRole('button', { name: 'Open shift' }).click();
    await expect(page.getByText(/Shift open since/)).toBeVisible();

    await page.getByRole('button', { name: 'Table T1, free' }).click();
    await expect(page.getByText('Table T1')).toBeVisible();

    await page.getByRole('button', { name: /Paneer Tikka/ }).click();
    await dialog(page).getByRole('button', { name: /^Full/ }).click();
    await dialog(page).getByRole('button', { name: /^Add/ }).click();

    // 280 + 5% GST
    await expect(page.getByText('₹294').filter({ visible: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Send KOT' }).click();
    await expect(page.getByText(/KOT #\d+ sent/)).toBeVisible();

    await page.getByRole('button', { name: /^Pay/ }).click();
    const pay = dialog(page);
    await expect(pay.getByText('Amount due')).toBeVisible();
    await pay.getByRole('button', { name: '₹500' }).click();
    await expect(pay.getByText('Return change')).toBeVisible();
    await pay.getByRole('button', { name: 'Complete' }).click();

    await expect(page.getByText(/Return ₹206 change/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Table T1, free' })).toBeVisible();
  });

  await test.step('the drawer knows about the sale, and a closed shift can be reopened', async () => {
    await page.getByRole('button', { name: 'Cash drawer' }).click();
    // 1000 to start with + 294 cash
    await expect(dialog(page).getByText('₹1,294')).toBeVisible({ timeout: 5_000 });
    await dialog(page).getByRole('tab', { name: 'Close shift' }).click();
    // counted without knowing the answer
    await expect(dialog(page).getByText('₹1,294')).toBeHidden();
    await dialog(page).getByLabel('Cash counted in drawer').fill('1200');
    await dialog(page).getByRole('button', { name: 'Check' }).click();
    await expect(dialog(page).getByText('₹94 short')).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Count again' }).click();
    await dialog(page).getByLabel('Cash counted in drawer').fill('1294');
    await dialog(page).getByRole('button', { name: 'Check' }).click();
    await expect(dialog(page).getByText('Matches exactly')).toBeVisible();
    await dialog(page)
      .getByRole('button', { name: /^Close shift and/ })
      .click();
    await expect(page.getByText('No cash shift is open')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('button', { name: 'Open shift' })).toBeVisible();
  });

  await test.step('get back to the dashboard from the POS and the kitchen', async () => {
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText('Today’s sales')).toBeVisible();
    await expect(page.getByText('₹294').first()).toBeVisible();
    await expect(page.getByText('No open orders right now.')).toBeVisible();
    await page.getByRole('link', { name: 'Kitchen', exact: true }).click();
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  await test.step('the kitchen sees the ticket and marks it ready', async () => {
    await page.goto('/kitchen');
    await expect(page.getByText('Paneer Tikka')).toBeVisible();
    await page.getByRole('button', { name: 'Start' }).click();
    await page.getByRole('button', { name: 'Ready' }).click();
    await expect(page.getByRole('button', { name: 'Served' })).toBeVisible();
  });

  await test.step('the sale shows up in reports and order history', async () => {
    await page.goto('/dashboard/reports');
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByText('Net sales')).toBeVisible();
    await expect(page.getByText('₹294').filter({ visible: true }).first()).toBeVisible();

    await page.getByRole('tab', { name: 'GST' }).click();
    await expect(page.getByText('CGST 2.5%')).toBeVisible();
    const file = page.waitForEvent('download');
    await page.getByRole('button', { name: 'File for your CA' }).click();
    const text = readFileSync(await (await file).path(), 'utf8');
    expect(text).toMatch(/996331,Restaurant service,5,1,280,7,7,0,0/);

    await page.goto('/dashboard/orders');
    await page.getByText('#1', { exact: true }).click();
    await expect(dialog(page).getByText('Paneer Tikka')).toBeVisible();
    await expect(dialog(page).getByText('Cash')).toBeVisible();
  });

  await test.step('add a waiter who can sign in', async () => {
    await page.goto('/dashboard/staff');
    await page.getByRole('button', { name: 'Add staff' }).click();
    const sheet = dialog(page);
    await sheet.getByLabel('Name').fill('Ravi');
    await sheet.getByLabel('Password').fill('waiter123');
    await sheet.getByLabel('PIN').fill('4321');
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Ravi is added')).toBeVisible();
  });

  await test.step('track stock', async () => {
    await page.goto('/dashboard/inventory');
    await page.getByRole('button', { name: 'Add stock item' }).first().click();
    await dialog(page).getByLabel('Name').fill('Paneer');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Stock item added')).toBeVisible();

    await page.getByRole('button', { name: 'Update' }).click();
    await dialog(page).getByLabel('Counted').fill('2');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('cell', { name: /2 kg/ })).toBeVisible();
  });

  await test.step('every dashboard page loads', async () => {
    for (const [path, text] of [
      ['/dashboard/customers', 'Customers'],
      ['/dashboard/purchases', 'Purchases'],
      ['/dashboard/activity', 'Activity'],
      ['/dashboard/settings', 'Kitchen stations'],
    ]) {
      await page.goto(path);
      await expect(page.getByText(text).first()).toBeVisible();
    }
  });
});

test('an ended session leads to the sign-in page, not in circles', async ({ page, browser }) => {
  const email = `ended-${Date.now()}@test.dev`;
  const { request } = page;
  await expect(async () => {
    expect((await request.post('/api/auth/code', { data: { email } })).ok()).toBeTruthy();
  }).toPass({ intervals: [10_000], timeout: 90_000 });
  await request.post('/api/auth/code/verify', { data: { email, code: CODE } });
  await request.post('/api/onboarding', {
    data: {
      ownerName: 'Ended Owner',
      phone: '9876500003',
      businessName: 'Ended Cafe',
      businessType: 'CAFE',
      city: 'Agra',
      stateCode: '09',
    },
  });
  await page.goto('/dashboard');
  await expect(page.getByText('Getting started')).toBeVisible();

  // ended from somewhere else, so this browser still holds the old cookie
  const other = await browser.newContext({ storageState: await page.context().storageState() });
  expect((await other.request.post('/api/auth/logout')).ok()).toBeTruthy();
  await other.close();

  await page.reload();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByLabel('Email')).toBeVisible();
  await page.goto('/pos');
  await expect(page).toHaveURL(/\/login/);
});

/** The sheet or dialog that is currently open. */
const dialog = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]').last();
