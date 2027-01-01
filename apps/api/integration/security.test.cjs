const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes } = require('node:crypto');
const net = require('node:net');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');
const { startRazorpay, KEY_ID, KEY_SECRET } = require('./support/razorpay.cjs');

// This suite starts the real API. Never point it at a shop's database.
const databaseUrl = process.env.SECURITY_DATABASE_URL;
if (!databaseUrl)
  throw new Error('SECURITY_DATABASE_URL must name an isolated rizzoto_security database');
const database = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1'].includes(database.hostname) ||
  database.pathname !== '/rizzoto_security'
) {
  throw new Error('Security tests require a local database named rizzoto_security');
}
const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const run = randomUUID();
const password = `Restaurant-${randomBytes(12).toString('hex')}`;
const pin = '483726';
let api,
  server,
  logs = '',
  requestNumber = 0;
let owner, outsider, business, outletA, outletB, role, menuItem, ingredient;
let webOrigin, razorpay;
const streams = new Set();

async function until(condition, message, timeout = 10_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await condition();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(message);
}

async function request(actor, method, route, body, status = 200) {
  const n = ++requestNumber;
  const response = await fetch(`${api}/api${route}`, {
    method,
    headers: {
      'content-type': 'application/json',
      // Exercise the account limit across client IPs, with the real IP limit enabled.
      'x-forwarded-for': `198.18.${Math.floor(n / 250)}.${(n % 250) + 1}`,
      ...(actor?.cookie && { cookie: actor.cookie }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  const allowed = Array.isArray(status) ? status : [status];
  assert.ok(
    allowed.includes(response.status),
    `${method} ${route}: HTTP ${response.status} ${JSON.stringify(data)}`,
  );
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  return { data, cookie, status: response.status };
}

async function loginCode(email) {
  const offset = logs.length;
  await request(null, 'POST', '/auth/code', { email });
  return until(() => {
    const line = logs
      .slice(offset)
      .split('\n')
      .reverse()
      .find((value) => value.includes(`Login code for ${email}:`));
    return line?.match(/: (\d{6})/)?.[1];
  }, 'API did not generate a login code');
}

async function onboard(label) {
  const email = `${label}-${run}@example.test`.toLowerCase();
  const code = await loginCode(email);
  const signup = await request(null, 'POST', '/auth/code/verify', { email, code });
  return request(
    signup,
    'POST',
    '/onboarding',
    {
      ownerName: `${label} Owner`,
      phone: '9876543210',
      businessName: `${label} Restaurant`,
      businessType: 'RESTAURANT',
      city: 'Indore',
      stateCode: '23',
    },
    201,
  );
}

async function staff(name) {
  return (
    await request(
      owner,
      'POST',
      '/staff',
      {
        name,
        roleId: role.id,
        password,
        pin,
        outletIds: [outletA.id],
      },
      201,
    )
  ).data;
}

function staffCredentials(person, suppliedPassword = password) {
  return {
    businessCode: business.businessCode,
    employeeCode: person.employeeCode,
    password: suppliedPassword,
  };
}

async function staffSession(person) {
  return request(null, 'POST', '/auth/staff-login', staffCredentials(person));
}

async function order(outlet = outletA, phone) {
  const result = (
    await request(
      owner,
      'POST',
      '/orders',
      {
        outletId: outlet.id,
        type: 'TAKEAWAY',
        ...(phone && { customerPhone: phone, customerName: 'Restaurant customer' }),
      },
      201,
    )
  ).data;
  await request(
    owner,
    'POST',
    `/orders/${result.id}/items`,
    {
      items: [{ menuItemId: menuItem.id, quantity: 1 }],
    },
    201,
  );
  return result;
}

async function billedOrder(phone) {
  const result = await order(outletA, phone);
  const billed = (await request(owner, 'POST', `/orders/${result.id}/bill`, {})).data;
  assert.equal(Number(billed.grandTotal), 100);
  return billed;
}

const payment = (amount, method = 'CARD', id = randomUUID()) => ({
  payments: [{ id, method, amount }],
});

async function openStream(actor, outletId = outletA.id, expected = 200) {
  const controller = new AbortController();
  const response = await fetch(`${api}/api/events?outletId=${outletId}`, {
    headers: { cookie: actor.cookie },
    signal: controller.signal,
  });
  assert.equal(response.status, expected);
  if (expected !== 200) {
    await response.text();
    return null;
  }
  const stream = { controller, text: '', closed: false };
  streams.add(stream);
  const reader = response.body.getReader();
  stream.done = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        stream.text += Buffer.from(value).toString();
      }
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      stream.closed = true;
      streams.delete(stream);
    }
  })();
  await until(
    () => stream.text.includes('ping'),
    'Stream did not authorize and send its initial ping',
  );
  return stream;
}

async function closeStream(stream) {
  stream.controller.abort();
  await stream.done;
}

async function startApi() {
  razorpay ??= await startRazorpay();
  server = spawn(process.execPath, ['dist/main.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      PORT: new URL(api).port,
      NODE_ENV: 'test',
      OTP_SECRET: randomBytes(32).toString('hex'),
      WEB_URL: webOrigin ?? api,
      DEV_LOGIN_CODE: '',
      RESEND_API_KEY: '',
      RAZORPAY_API_URL: razorpay.url,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => {
    logs += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    logs += chunk.toString();
  });
  await until(
    async () => {
      if (server.exitCode !== null) throw new Error(`API exited: ${logs.slice(-2000)}`);
      try {
        return (await fetch(`${api}/api/health`)).ok;
      } catch {
        return false;
      }
    },
    'API did not start',
    90_000,
  );
}

async function stopApi() {
  if (server && server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
}

before(
  async () => {
    await db.$connect();
    const socket = net.createServer();
    await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
    const port = socket.address().port;
    await new Promise((resolve) => socket.close(resolve));
    api = `http://127.0.0.1:${port}`;
    if (process.env.PMS_UI_TEST === '1') {
      const webSocket = net.createServer();
      await new Promise((resolve) => webSocket.listen(0, '127.0.0.1', resolve));
      webOrigin = `http://localhost:${webSocket.address().port}`;
      await new Promise((resolve) => webSocket.close(resolve));
    }
    await startApi();

    owner = await onboard('Security');
    outsider = await onboard('Other');
    business = (await request(owner, 'GET', '/business')).data;
    outletA = (await request(owner, 'GET', '/outlets')).data[0];
    outletB = (
      await request(
        owner,
        'POST',
        '/outlets',
        {
          name: 'Airport branch',
          code: 'AIRPORT',
          city: 'Indore',
          stateCode: '23',
        },
        201,
      )
    ).data;
    role = (
      await request(
        owner,
        'POST',
        '/roles',
        {
          name: 'Branch operator',
          permissions: ['order.take', 'bill.settle', 'outlet.manage'],
        },
        201,
      )
    ).data;
    const category = (await request(owner, 'POST', '/menu/categories', { name: 'Lunch' }, 201))
      .data;
    menuItem = (
      await request(
        owner,
        'POST',
        '/menu/items',
        {
          categoryId: category.id,
          name: 'Vegetable thali',
          foodType: 'VEG',
          basePrice: 100,
        },
        201,
      )
    ).data;
    await request(owner, 'POST', '/shifts', { outletId: outletA.id, openingCash: 500 }, 201);
    ingredient = (
      await request(
        owner,
        'POST',
        '/inventory/items',
        {
          name: 'Rice',
          baseUnit: 'G',
        },
        201,
      )
    ).data;
    await request(
      owner,
      'POST',
      '/inventory/adjustments',
      {
        outletId: outletA.id,
        inventoryItemId: ingredient.id,
        kind: 'OPENING',
        quantity: 100_000,
      },
      201,
    );
    await request(owner, 'PUT', `/inventory/recipes/${menuItem.id}`, {
      ingredients: [{ inventoryItemId: ingredient.id, quantity: 200 }],
    });
  },
  { timeout: 120_000 },
);

after(async () => {
  await Promise.all([...streams].map(closeStream));
  await stopApi();
  await razorpay.stop();
  await db.$disconnect();
});

test('9: competing card payments cannot overpay a real bill', async () => {
  const bill = await billedOrder();
  const results = await Promise.all(
    [80, 80].map((amount) =>
      request(owner, 'POST', `/orders/${bill.id}/payments`, payment(amount), [200, 400]),
    ),
  );
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 400]);
  // Either request may win: examine storage and then settle the remainder.
  const row = await db.order.findUniqueOrThrow({ where: { id: bill.id } });
  assert.equal(Number(row.paidTotal), 80);
  assert.equal(await db.payment.count({ where: { orderId: bill.id } }), 1);
  await request(owner, 'POST', `/orders/${bill.id}/payments`, payment(20));
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: bill.id } })).status, 'PAID');
});

test('9: concurrent retries create one payment and close the order once', async () => {
  const bill = await billedOrder('9876543211');
  const body = payment(100);
  await Promise.all(
    Array.from({ length: 6 }, () => request(owner, 'POST', `/orders/${bill.id}/payments`, body)),
  );
  assert.equal(await db.payment.count({ where: { orderId: bill.id } }), 1);
  const customer = await db.customer.findUniqueOrThrow({ where: { id: bill.customerId } });
  assert.equal(customer.visits, 1);
  assert.equal(Number(customer.totalSpent), 100);
  const movements = await db.stockMovement.findMany({
    where: { referenceId: bill.id, type: 'SALE' },
  });
  assert.equal(movements.length, 1);
  assert.equal(Number(movements[0].quantity), -200);
});

test('9: reopening a bill cannot race with taking its payment', async () => {
  const bill = await billedOrder();
  const results = await Promise.all([
    request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100), [200, 400]),
    request(owner, 'POST', `/orders/${bill.id}/reopen`, { reason: 'Change the bill' }, [200, 400]),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 400]);
  const saved = await db.order.findUniqueOrThrow({ where: { id: bill.id } });
  const paid = results[0].status === 200;
  assert.equal(saved.status, paid ? 'PAID' : 'OPEN');
  assert.equal(await db.payment.count({ where: { orderId: bill.id } }), paid ? 1 : 0);
  assert.equal(
    await db.invoice.count({ where: { orderId: bill.id, status: 'ISSUED' } }),
    paid ? 1 : 0,
  );
});

test('9: voiding a bill racing with payment leaves no successful payment or duplicate stock reversal', async () => {
  const bill = await billedOrder('9876543215');
  const [paid] = await Promise.all([
    request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100, 'CREDIT'), [200, 400]),
    request(owner, 'POST', `/orders/${bill.id}/void`, { reason: 'Customer cancelled' }),
  ]);
  assert.equal((await db.order.findUniqueOrThrow({ where: { id: bill.id } })).status, 'VOID');
  assert.equal(await db.payment.count({ where: { orderId: bill.id, status: 'SUCCESS' } }), 0);
  const customer = await db.customer.findUniqueOrThrow({ where: { id: bill.customerId } });
  assert.equal(Number(customer.creditBalance), 0);
  assert.equal(customer.visits, 0);
  const movements = await db.stockMovement.findMany({ where: { referenceId: bill.id } });
  assert.equal(movements.length, paid.status === 200 ? 2 : 0);
  assert.equal(
    movements.reduce((sum, row) => sum + Number(row.quantity), 0),
    0,
  );
});

test('9: concurrent payments on an open order issue a single invoice', async () => {
  const bill = await order(outletA, '9876543212');
  const body = payment(100);
  await Promise.all(
    Array.from({ length: 4 }, () => request(owner, 'POST', `/orders/${bill.id}/payments`, body)),
  );
  assert.equal(await db.invoice.count({ where: { orderId: bill.id, status: 'ISSUED' } }), 1);
  assert.equal(await db.payment.count({ where: { orderId: bill.id } }), 1);
});

test('9: cash change and duplicate payment validation still work', async () => {
  const bill = await billedOrder();
  const body = payment(150, 'CASH');
  assert.equal((await request(owner, 'POST', `/orders/${bill.id}/payments`, body)).data.change, 50);
  await request(owner, 'POST', `/orders/${bill.id}/payments`, body);
  assert.equal(
    Number((await db.order.findUniqueOrThrow({ where: { id: bill.id } })).paidTotal),
    100,
  );
  const other = await billedOrder();
  await request(owner, 'POST', `/orders/${other.id}/payments`, body, 400);
  await request(
    owner,
    'POST',
    `/orders/${other.id}/payments`,
    { payments: [body.payments[0], body.payments[0]] },
    400,
  );
  assert.equal(await db.payment.count({ where: { orderId: other.id } }), 0);
});

test('9: competing settlements cannot produce a negative customer balance', async () => {
  const bill = await billedOrder('9876543213');
  await request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100, 'CREDIT'));
  const route = `/customers/${bill.customerId}/settle`;
  const outcomes = await Promise.all(
    [80, 80].map(async (amount) => {
      const response = await fetch(`${api}/api${route}`, {
        method: 'POST',
        headers: { cookie: owner.cookie, 'content-type': 'application/json' },
        body: JSON.stringify({ amount, method: 'CARD' }),
      });
      await response.text();
      return response.status;
    }),
  );
  assert.deepEqual(outcomes.sort(), [200, 400]);
  assert.equal(
    Number((await db.customer.findUniqueOrThrow({ where: { id: bill.customerId } })).creditBalance),
    20,
  );
  assert.equal(
    await db.auditLog.count({
      where: { entityId: bill.customerId, action: 'customer.dues_settled' },
    }),
    1,
  );
  await request(owner, 'POST', route, { amount: 20, method: 'CASH' });
  assert.equal(
    Number((await db.customer.findUniqueOrThrow({ where: { id: bill.customerId } })).creditBalance),
    0,
  );
});

const drawer = async () =>
  (await request(owner, 'GET', `/shifts/current?outletId=${outletA.id}`)).data;
const onHand = async () =>
  (await request(owner, 'GET', `/inventory/stock?outletId=${outletA.id}`)).data.find(
    (row) => row.id === ingredient.id,
  ).quantity;

test('qa: voiding a part-paid bill takes the cash back out of the drawer', async () => {
  const bill = await billedOrder();
  const before = (await drawer()).expectedCash;
  await request(owner, 'POST', `/orders/${bill.id}/payments`, payment(40, 'CASH'));
  assert.equal((await drawer()).expectedCash, before + 40);
  await request(owner, 'POST', `/orders/${bill.id}/void`, { reason: 'Guest left early' });
  assert.equal((await drawer()).expectedCash, before);
});

test('qa: parallel sales of one dish all come off the stock', async () => {
  const bills = [];
  for (let i = 0; i < 6; i++) bills.push(await billedOrder());
  const before = await onHand();
  await Promise.all(
    bills.map((bill) => request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100))),
  );
  assert.equal(await onHand(), before - 6 * 200);
});

test('qa: an item added while the bill prints is on the bill or refused', async () => {
  for (let i = 0; i < 8; i++) {
    const { id } = await order();
    await Promise.all([
      request(owner, 'POST', `/orders/${id}/bill`, {}),
      request(
        owner,
        'POST',
        `/orders/${id}/items`,
        { items: [{ menuItemId: menuItem.id, quantity: 1 }] },
        [201, 400],
      ),
    ]);
    const result = (await request(owner, 'GET', `/orders/${id}`)).data;
    const invoice = await db.invoice.findFirst({ where: { orderId: id, status: 'ISSUED' } });
    assert.equal(Number(invoice.grandTotal), Number(result.grandTotal));
    assert.ok(result.items.every((item) => item.status !== 'PENDING'));
    await request(owner, 'POST', `/orders/${id}/void`, { reason: 'Test clean-up' });
  }
});

test('qa: dues paid in cash reach the drawer, and credit cannot pay off credit', async () => {
  const bill = await billedOrder('9855555555');
  await request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100, 'CREDIT'));
  const { customerId } = (await request(owner, 'GET', `/orders/${bill.id}`)).data;
  const route = `/customers/${customerId}/settle`;
  await request(owner, 'POST', route, { amount: 100, method: 'CREDIT' }, 400);
  const before = (await drawer()).expectedCash;
  await request(owner, 'POST', route, { amount: 100, method: 'CASH', outletId: outletA.id });
  assert.equal((await drawer()).expectedCash, before + 100);
});

test('qa: one shift at a time, and closed shifts keep their figures', async () => {
  const bill = await billedOrder();
  await request(owner, 'POST', `/orders/${bill.id}/payments`, payment(100, 'CASH'));
  for (const open of (await request(owner, 'GET', `/orders/active?outletId=${outletA.id}`)).data)
    await request(owner, 'POST', `/orders/${open.id}/void`, { reason: 'Test clean-up' });
  const old = await drawer();
  await request(owner, 'POST', `/shifts/${old.id}/close`, { closingCash: old.expectedCash });
  const opened = await Promise.all(
    [1, 2, 3, 4].map(() =>
      request(owner, 'POST', '/shifts', { outletId: outletA.id, openingCash: 500 }, [201, 409]),
    ),
  );
  assert.equal(opened.filter((r) => r.status === 201).length, 1);

  await request(owner, 'POST', `/orders/${bill.id}/void`, { reason: 'Complaint next day' });
  const closed = (await request(owner, 'GET', `/shifts/${old.id}`)).data;
  assert.equal(closed.expectedCash, old.expectedCash);
  assert.equal((await drawer()).expectedCash, 400);
});

test('qa: a table with a running order cannot be removed', async () => {
  await request(
    owner,
    'POST',
    `/outlets/${outletA.id}/tables/bulk`,
    { prefix: 'QA', start: 1, count: 1 },
    201,
  );
  const floor = (await request(owner, 'GET', `/outlets/${outletA.id}/floor`)).data;
  const table = floor.tables.find((t) => t.name === 'QA1');
  const { id } = (
    await request(
      owner,
      'POST',
      '/orders',
      { outletId: outletA.id, type: 'DINE_IN', tableId: table.id },
      201,
    )
  ).data;
  await request(owner, 'DELETE', `/tables/${table.id}`, undefined, 400);
  await request(owner, 'PATCH', `/tables/${table.id}`, { isActive: false }, 400);
  await request(owner, 'POST', `/orders/${id}/void`, { reason: 'Test clean-up' });
  await request(owner, 'DELETE', `/tables/${table.id}`, undefined, [200, 204]);
});

test('qa: open tills hear about menu, table and price changes', async () => {
  const stream = await openStream(owner);
  const heard = () => (stream.text.match(/"type":"menu"/g) ?? []).length;
  const changes = [
    ['PATCH', `/menu/items/${menuItem.id}`, { description: 'New text' }],
    ['PATCH', `/outlets/${outletA.id}`, { settings: { billFooter: 'Thank you' } }],
    ['POST', `/outlets/${outletA.id}/tables/bulk`, { prefix: 'EV', start: 1, count: 1 }],
  ];
  for (const [method, route, body] of changes) {
    const before = heard();
    await request(owner, method, route, body, [200, 201]);
    await until(() => heard() > before, `${method} ${route} did not reach the till`);
  }
  await closeStream(stream);
});

test('qa: an ended session also clears its cookie', async () => {
  const actor = await staffSession(await staff('Leaving operator'));
  await request(actor, 'POST', '/auth/logout');
  const refused = await request(actor, 'GET', '/auth/me', undefined, 401);
  assert.match(refused.cookie, /pos_session=(;|$)/);
});

test('qa: impossible dates are refused, not a server error', async () => {
  const range = `from=2026-02-31&to=2026-03-01&outletId=${outletA.id}`;
  await request(owner, 'GET', `/reports/sales?${range}`, undefined, 400);
  await request(owner, 'GET', `/orders?${range}`, undefined, 400);
});

test('10: concurrent PIN failures lock the account across client IPs', async () => {
  const person = await staff('PIN operator');
  const device = await request(
    owner,
    'POST',
    '/devices',
    { outletId: outletA.id, name: 'Security counter' },
    201,
  );
  await Promise.all(
    Array.from({ length: 10 }, () =>
      request(device, 'POST', '/auth/pin', { userId: person.id, pin: '000000' }, 401),
    ),
  );
  const locked = await db.user.findUniqueOrThrow({ where: { id: person.id } });
  assert.equal(locked.pinFailures, 5);
  assert.ok(locked.pinLockedAt);
  await request(device, 'POST', '/auth/pin', { userId: person.id, pin }, 401);
  // A password login remains independent of the PIN lock.
  await staffSession(person);
  await db.user.update({
    where: { id: person.id },
    data: { pinLockedAt: new Date(Date.now() - 301_000) },
  });
  await request(device, 'POST', '/auth/pin', { userId: person.id, pin });
  const unlocked = await db.user.findUniqueOrThrow({ where: { id: person.id } });
  assert.equal(unlocked.pinFailures, 0);
  assert.equal(unlocked.pinLockedAt, null);
});

test('11: outlet updates respect staff scope and tenant ownership', async () => {
  const actor = await staffSession(await staff('Outlet operator'));
  await request(actor, 'PATCH', `/outlets/${outletB.id}`, { isActive: false }, 403);
  assert.equal((await db.outlet.findUniqueOrThrow({ where: { id: outletB.id } })).isActive, true);
  await request(actor, 'PATCH', `/outlets/${outletA.id}`, {
    settings: { billFooter: 'Thank you' },
  });
  await request(owner, 'PATCH', `/outlets/${outletB.id}`, {
    settings: { billFooter: 'Airport branch' },
  });
  await request(outsider, 'PATCH', `/outlets/${outletA.id}`, { isActive: false }, 404);
});

test('12: customer history contains only orders from allowed outlets', async () => {
  const first = await order(outletA, '9876543214');
  const second = await order(outletB, '9876543214');
  const actor = await staffSession(await staff('History operator'));
  const history = (await request(actor, 'GET', `/customers/${first.customerId}`)).data.orders;
  assert.deepEqual(
    history.map((row) => row.id),
    [first.id],
  );
  const all = (await request(owner, 'GET', `/customers/${first.customerId}`)).data.orders;
  assert.ok(all.some((row) => row.id === second.id));
  await request(outsider, 'GET', `/customers/${first.customerId}`, undefined, 404);
});

test('13: a generated OTP creates only one session under concurrent verification', async () => {
  const email = `security-${run}@example.test`;
  const code = await loginCode(email);
  const user = await db.user.findUniqueOrThrow({ where: { email } });
  const before = await db.session.count({ where: { userId: user.id } });
  const statuses = await Promise.all(
    Array.from({ length: 8 }, async () => {
      const n = ++requestNumber;
      const response = await fetch(`${api}/api/auth/code/verify`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': `198.19.0.${(n % 250) + 1}`,
        },
        body: JSON.stringify({ email, code }),
      });
      await response.text();
      return response.status;
    }),
  );
  assert.equal(statuses.filter((status) => status === 200).length, 1);
  assert.equal(statuses.filter((status) => status === 400).length, 7);
  assert.equal(await db.session.count({ where: { userId: user.id } }), before + 1);
});

test('13: concurrent wrong OTP attempts stop at five', async () => {
  const email = `attempts-${run}@example.test`;
  const correct = await loginCode(email);
  const wrong = correct === '000000' ? '999999' : '000000';
  await Promise.all(
    Array.from({ length: 10 }, () =>
      request(null, 'POST', '/auth/code/verify', { email, code: wrong }, 400),
    ),
  );
  const otp = await db.otpCode.findFirstOrThrow({
    where: { email },
    orderBy: { createdAt: 'desc' },
  });
  assert.equal(otp.attempts, 5);
  assert.equal(otp.verifiedAt, null);
  await request(null, 'POST', '/auth/code/verify', { email, code: correct }, 400);
});

test('14: live notifications work, then stop after logout', async () => {
  const actor = await staffSession(await staff('Live operator'));
  const stream = await openStream(actor);
  const created = await order();
  await until(() => stream.text.includes(created.id), 'Authorized order event was not delivered');
  await request(actor, 'POST', '/auth/logout');
  await until(() => stream.closed, 'Logged-out stream stayed open', 4_000);
  await request(actor, 'GET', '/auth/me', undefined, 401);
});

test('14: idle streams close after outlet reassignment, expiry, deactivation and outlet closure', async () => {
  for (const change of ['outlet', 'expiry', 'inactive', 'disabled-outlet']) {
    const person = await staff(`Stream ${change} operator`);
    const actor = await staffSession(person);
    const stream = await openStream(actor);
    if (change === 'outlet')
      await request(owner, 'PATCH', `/staff/${person.id}`, { outletIds: [outletB.id] });
    if (change === 'inactive')
      await request(owner, 'PATCH', `/staff/${person.id}`, { status: 'INACTIVE' });
    if (change === 'expiry')
      await db.session.updateMany({
        where: { userId: person.id },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
    if (change === 'disabled-outlet')
      await request(owner, 'PATCH', `/outlets/${outletA.id}`, { isActive: false });
    await until(() => stream.closed, `${change} did not close the stream`, 4_000);
    if (change === 'disabled-outlet')
      await request(owner, 'PATCH', `/outlets/${outletA.id}`, { isActive: true });
  }
});

test('14: revoking a device closes its PIN-authenticated event stream', async () => {
  const person = await staff('Device stream operator');
  const device = await request(
    owner,
    'POST',
    '/devices',
    {
      outletId: outletA.id,
      name: 'Revocation counter',
    },
    201,
  );
  const actor = await request(device, 'POST', '/auth/pin', { userId: person.id, pin });
  const stream = await openStream(actor);
  await request(owner, 'DELETE', `/devices/${device.data.id}`, undefined, 204);
  await until(() => stream.closed, 'Revoked device stream stayed open', 4_000);
  await request(actor, 'GET', '/auth/me', undefined, 401);
});

test('14: connection limit applies across sessions and releases slots on disconnect', async () => {
  const person = await staff('Connection operator');
  const actors = await Promise.all([staffSession(person), staffSession(person)]);
  const opened = [];
  try {
    for (let i = 0; i < 5; i++) opened.push(await openStream(actors[i % 2]));
    await openStream(actors[1], outletA.id, 429);
    await closeStream(opened.pop());
    await new Promise((resolve) => setTimeout(resolve, 100));
    opened.push(await openStream(actors[1]));
  } finally {
    await Promise.all(opened.map(closeStream));
  }
});

// ---- QR ordering -------------------------------------------------------------

async function qrTable(name) {
  const table = (await request(owner, 'POST', `/outlets/${outletA.id}/tables`, { name }, 201)).data;
  const codes = (await request(owner, 'POST', `/outlets/${outletA.id}/qr-codes`)).data;
  const url = new URL(codes.find((c) => c.table.id === table.id).url);
  return { table, token: url.searchParams.get('c') };
}

const guestOrder = (extra = {}) => ({
  id: randomUUID(),
  guestId: randomUUID(),
  items: [{ menuItemId: menuItem.id, quantity: 2 }],
  ...extra,
});

const guestState = async (token, id) =>
  (await request(null, 'GET', `/qr/${token}/orders?ids=${id}`)).data[0];

const waitingAt = async (table) =>
  (await request(owner, 'GET', `/qr-orders?outletId=${outletA.id}`)).data.requests.filter(
    (r) => r.table.id === table.id,
  );

test('17: a QR order reaches the kitchen only after staff accept it, at the menu price', async () => {
  const { table, token } = await qrTable('QR-1');
  const menu = (await request(null, 'GET', `/qr/${token}`)).data;
  assert.equal(menu.table.name, 'QR-1');
  assert.equal(menu.accepting, true);
  assert.ok(menu.items.some((i) => i.id === menuItem.id));
  assert.ok(!JSON.stringify(menu).includes(outletA.tenantId ?? business.id), 'leaks no ids');

  // a phone cannot name its own price
  await request(
    null,
    'POST',
    `/qr/${token}/orders`,
    guestOrder({ items: [{ menuItemId: menuItem.id, quantity: 1, price: 1 }] }),
    400,
  );

  const body = guestOrder({ guestName: 'Asha' });
  await request(null, 'POST', `/qr/${token}/orders`, body, 201);
  await request(null, 'POST', `/qr/${token}/orders`, body, 201); // the phone retries
  assert.equal(await db.order.count({ where: { tableId: table.id } }), 0);
  const [waiting, ...rest] = await waitingAt(table);
  assert.equal(rest.length, 0);
  assert.equal(waiting.guestName, 'Asha');
  assert.equal(waiting.lines[0].price, 100);

  const accepted = (await request(owner, 'POST', `/qr-orders/${body.id}/accept`)).data;
  assert.equal(accepted.kots.length, 1);
  const saved = (await request(owner, 'GET', `/orders/${accepted.orderId}`)).data;
  assert.equal(saved.source, 'QR');
  assert.equal(saved.tableId, table.id);
  assert.equal(Number(saved.grandTotal), 200);
  assert.equal(saved.items[0].status, 'SENT');
  assert.equal((await waitingAt(table)).length, 0);
  const state = await guestState(token, body.id);
  assert.equal(state.status, 'ACCEPTED');
  assert.equal(state.lines[0].status, 'SENT');
});

test('17: two staff accepting together make one order, and a second round joins it', async () => {
  const { table, token } = await qrTable('QR-2');
  const first = guestOrder();
  await request(null, 'POST', `/qr/${token}/orders`, first, 201);
  const answers = await Promise.all(
    [1, 2, 3].map(() =>
      request(owner, 'POST', `/qr-orders/${first.id}/accept`, undefined, [200, 409]),
    ),
  );
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 409, 409]);
  const { orderId } = answers.find((a) => a.status === 200).data;

  // a dish the waiter is still adding must not go to the kitchen with the guest's
  await request(
    owner,
    'POST',
    `/orders/${orderId}/items`,
    { items: [{ menuItemId: menuItem.id, quantity: 1 }] },
    201,
  );
  // two guests at the table, accepted at the same moment
  const more = [guestOrder(), guestOrder()];
  for (const m of more) await request(null, 'POST', `/qr/${token}/orders`, m, 201);
  await Promise.all(more.map((m) => request(owner, 'POST', `/qr-orders/${m.id}/accept`)));

  assert.equal(await db.order.count({ where: { tableId: table.id } }), 1);
  const saved = (await request(owner, 'GET', `/orders/${orderId}`)).data;
  assert.equal(Number(saved.grandTotal), 700);
  assert.deepEqual(saved.items.map((i) => i.status).sort(), ['PENDING', 'SENT', 'SENT', 'SENT']);
});

test('17: accepting is refused once the bill is printed, and the request stays', async () => {
  const { table, token } = await qrTable('QR-3');
  const first = guestOrder();
  await request(null, 'POST', `/qr/${token}/orders`, first, 201);
  const { orderId } = (await request(owner, 'POST', `/qr-orders/${first.id}/accept`)).data;
  await request(owner, 'POST', `/orders/${orderId}/bill`, {});
  const late = guestOrder();
  await request(null, 'POST', `/qr/${token}/orders`, late, 201);
  await request(owner, 'POST', `/qr-orders/${late.id}/accept`, undefined, 400);
  assert.equal((await waitingAt(table)).length, 1);

  await request(owner, 'POST', `/qr-orders/${late.id}/reject`, { reason: 'Bill is closed' }, 204);
  const state = await guestState(token, late.id);
  assert.equal(state.status, 'REJECTED');
  assert.equal(state.reason, 'Bill is closed');
  await request(owner, 'POST', `/qr-orders/${late.id}/accept`, undefined, 409);
});

test('17: other restaurants, other branches and guests cannot see or answer QR orders', async () => {
  const { token } = await qrTable('QR-4');
  const other = await qrTable('QR-5');
  const body = guestOrder();
  await request(null, 'POST', `/qr/${token}/orders`, body, 201);
  await request(null, 'GET', `/qr-orders?outletId=${outletA.id}`, undefined, 401);
  await request(null, 'POST', `/qr-orders/${body.id}/accept`, undefined, 401);
  await request(outsider, 'GET', `/qr-orders?outletId=${outletA.id}`, undefined, [403, 404]);
  await request(outsider, 'POST', `/qr-orders/${body.id}/accept`, undefined, 404);
  await request(outsider, 'POST', `/qr-orders/${body.id}/reject`, { reason: 'Mischief' }, 404);

  const person = await staff('QR other branch');
  await request(owner, 'PATCH', `/staff/${person.id}`, { outletIds: [outletB.id] });
  const session = await staffSession(person);
  await request(session, 'POST', `/qr-orders/${body.id}/accept`, undefined, 404);

  // another table's code shows nothing about this table
  assert.deepEqual(
    (await request(null, 'GET', `/qr/${other.token}/orders?ids=${body.id}`)).data,
    [],
  );
  // nor can it take a dish from another restaurant's menu
  await request(
    null,
    'POST',
    `/qr/${token}/orders`,
    guestOrder({ items: [{ menuItemId: randomUUID(), quantity: 1 }] }),
    404,
  );
});

test('17: one phone, one table and old requests are limited; pausing and new codes work', async () => {
  const { table, token } = await qrTable('QR-6');
  const guestId = randomUUID();
  const mine = await Promise.all(
    [1, 2, 3, 4].map(() =>
      request(null, 'POST', `/qr/${token}/orders`, guestOrder({ guestId }), [201, 429]),
    ),
  );
  assert.equal(mine.filter((r) => r.status === 201).length, 2);
  const crowd = await Promise.all(
    [1, 2, 3, 4, 5, 6].map(() =>
      request(null, 'POST', `/qr/${token}/orders`, guestOrder(), [201, 429]),
    ),
  );
  assert.equal(crowd.filter((r) => r.status === 201).length, 3);

  // nobody answered for half an hour
  const [old] = await waitingAt(table);
  await db.qrOrder.updateMany({
    where: { tableId: table.id },
    data: { createdAt: new Date(Date.now() - 31 * 60_000) },
  });
  assert.equal((await waitingAt(table)).length, 0);
  assert.equal((await guestState(token, old.id)).status, 'EXPIRED');
  await request(owner, 'POST', `/qr-orders/${old.id}/accept`, undefined, 409);

  await request(owner, 'PATCH', `/outlets/${outletA.id}`, { settings: { qrOrders: false } });
  assert.equal((await request(null, 'GET', `/qr/${token}`)).data.accepting, false);
  await request(null, 'POST', `/qr/${token}/orders`, guestOrder(), 400);
  await request(owner, 'PATCH', `/outlets/${outletA.id}`, { settings: { qrOrders: true } });

  await request(
    owner,
    'PUT',
    `/pos/menu/${menuItem.id}/stock`,
    { outletId: outletA.id, outOfStock: true },
    204,
  );
  await request(null, 'POST', `/qr/${token}/orders`, guestOrder(), 400);
  await request(
    owner,
    'PUT',
    `/pos/menu/${menuItem.id}/stock`,
    { outletId: outletA.id, outOfStock: false },
    204,
  );

  await request(outsider, 'POST', `/tables/${table.id}/qr-code/replace`, undefined, 404);
  const { url } = (await request(owner, 'POST', `/tables/${table.id}/qr-code/replace`)).data;
  await request(null, 'GET', `/qr/${token}`, undefined, 404);
  await request(null, 'GET', `/qr/${new URL(url).searchParams.get('c')}`);
});

const alertsAt = async (table) => {
  const { calls, payments } = (await request(owner, 'GET', `/qr-orders?outletId=${outletA.id}`))
    .data;
  return {
    calls: calls.filter((c) => c.table.id === table.id),
    payments: payments.filter((p) => p.table.name === table.name),
  };
};
const visit = async (token, guestId) =>
  (await request(null, 'GET', `/qr/${token}/visit?guestId=${guestId}`)).data;

/** A table whose guest ordered by phone and got the printed bill. */
async function billedTable(name) {
  const at = await qrTable(name);
  const guestId = randomUUID();
  const body = guestOrder({ guestId });
  await request(null, 'POST', `/qr/${at.token}/orders`, body, 201);
  const { orderId } = (await request(owner, 'POST', `/qr-orders/${body.id}/accept`)).data;
  await request(owner, 'POST', `/orders/${orderId}/bill`, {});
  return { ...at, guestId, orderId };
}
const connect = (keySecret = KEY_SECRET, status = 200, actor = owner) =>
  request(actor, 'PUT', `/outlets/${outletA.id}/razorpay`, { keyId: KEY_ID, keySecret }, status);
const startPay = async (at, status = 200) =>
  (await request(null, 'POST', `/qr/${at.token}/pay`, { guestId: at.guestId }, status)).data;
const checkPay = async (at) =>
  (await request(null, 'POST', `/qr/${at.token}/pay/check`, { guestId: at.guestId })).data;

test('18: calling a waiter alerts staff once until someone answers', async () => {
  const { table, token } = await qrTable('CALL-1');
  const guestId = randomUUID();
  const call = (kind, id = guestId, status = 200) =>
    request(null, 'POST', `/qr/${token}/calls`, { guestId: id, kind }, status);
  await call('DANCE', guestId, 400);
  await Promise.all([call('WAITER'), call('WAITER'), call('WAITER', randomUUID())]);
  const { calls } = await alertsAt(table);
  assert.equal(calls.length, 1, 'one errand, however often it was tapped');
  assert.equal(calls[0].kind, 'WAITER');
  assert.equal((await visit(token, guestId)).calls.WAITER, 'WAITING');

  await request(null, 'POST', `/table-calls/${calls[0].id}/done`, undefined, 401);
  await request(outsider, 'POST', `/table-calls/${calls[0].id}/done`, undefined, 404);
  await request(owner, 'POST', `/table-calls/${calls[0].id}/done`, undefined, 204);
  assert.equal((await alertsAt(table)).calls.length, 0);
  assert.equal((await visit(token, guestId)).calls.WAITER, 'SEEN');

  const many = await Promise.all(
    Array.from({ length: 12 }, () => call('WAITER', randomUUID(), [200, 429])),
  );
  assert.ok(many.some((m) => m.status === 429));
  assert.ok((await db.tableCall.count({ where: { tableId: table.id } })) <= 8);
});

test('18: only phones of this visit see the bill', async () => {
  const at = await billedTable('CALL-2');
  const stranger = randomUUID();
  const { bill } = await visit(at.token, at.guestId);
  assert.equal(bill.total, 200);
  assert.equal(
    bill.lines.reduce((sum, l) => sum + l.total, 0),
    bill.subtotal,
  );
  assert.equal(bill.paid, false);
  assert.equal(bill.online, false);
  assert.equal((await visit(at.token, stranger)).bill, null);

  // asking is not enough, staff have to answer
  await request(null, 'POST', `/qr/${at.token}/calls`, { guestId: stranger, kind: 'BILL' });
  assert.equal((await visit(at.token, stranger)).bill, null);
  const [asked] = (await alertsAt(at.table)).calls;
  await request(owner, 'POST', `/table-calls/${asked.id}/done`, undefined, 204);
  assert.equal((await visit(at.token, stranger)).bill.total, 200);

  // the next guests' bill is not theirs
  await request(owner, 'POST', `/orders/${at.orderId}/void`, { reason: 'Test is over' });
  assert.equal((await visit(at.token, at.guestId)).bill, null);
});

test('18: dish photos are checked, public by address and only changed by this restaurant', async () => {
  const route = `/menu/items/${menuItem.id}/photo`;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(5000)]);
  const send = (data, status = 200, actor = owner) =>
    request(actor, 'PUT', route, { data: data.toString('base64') }, status);
  await send(Buffer.from('<svg onload="alert(1)"/>'), 400);
  await send(Buffer.concat([jpeg, randomBytes(130_000)]), 400);
  await send(jpeg, 404, outsider);
  await send(jpeg, 401, null);
  const first = (await send(jpeg)).data.imageUrl;
  const shown = await fetch(`${api}${first}`);
  assert.equal(shown.status, 200);
  assert.equal(shown.headers.get('content-type'), 'image/jpeg');
  assert.equal(shown.headers.get('x-content-type-options'), 'nosniff');
  assert.match(shown.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), jpeg);

  const { token } = await qrTable('PHOTO-1');
  const second = (await send(jpeg)).data.imageUrl;
  assert.notEqual(second, first);
  assert.equal((await fetch(`${api}${first}`)).status, 404);
  const onMenu = (await request(null, 'GET', `/qr/${token}`)).data.items;
  assert.ok('imageUrl' in onMenu.find((i) => i.id === menuItem.id));
  await request(outsider, 'DELETE', route, undefined, 404);
  await request(owner, 'DELETE', route, undefined, 204);
  assert.equal((await fetch(`${api}${second}`)).status, 404);
});

test('19: Razorpay keys are checked, encrypted, hidden and only for the owner', async () => {
  await connect('wrongSecret12345', 400);
  await connect(KEY_SECRET, [403, 404], outsider);
  const waiter = { name: 'Only takes orders', permissions: ['order.take'] };
  const waiterRole = (await request(owner, 'POST', '/roles', waiter, 201)).data;
  const person = await staff('Keys waiter');
  await request(owner, 'PATCH', `/staff/${person.id}`, { roleId: waiterRole.id });
  await connect(KEY_SECRET, 403, await staffSession(person));
  const at = await billedTable('PAY-0');
  await startPay(at, 400); // nothing connected yet
  await connect();
  const shown = (await request(owner, 'GET', `/outlets/${outletA.id}/razorpay`)).data;
  assert.deepEqual(shown, { account: { keyId: KEY_ID, test: true } });
  const row = await db.onlinePaymentAccount.findUniqueOrThrow({ where: { outletId: outletA.id } });
  assert.ok(!row.secret.includes(KEY_SECRET));
  const logged = await db.auditLog.findMany({ where: { action: { startsWith: 'online_pay' } } });
  assert.ok(logged.length && !JSON.stringify(logged).includes(KEY_SECRET));
});

test('19: a bill is settled only when Razorpay has the money, and exactly once', async () => {
  const at = await billedTable('PAY-1');
  assert.equal((await visit(at.token, at.guestId)).bill.online, true);
  await request(null, 'POST', `/qr/${at.token}/pay`, { guestId: randomUUID() }, 400);

  // two taps and two phones share one Razorpay order, which can be paid only once
  const started = await Promise.all([startPay(at), startPay(at), startPay(at)]);
  assert.equal(new Set(started.map((s) => s.orderId)).size, 1);
  assert.equal(started[0].amount, 20_000);
  assert.ok(!JSON.stringify(started).includes(KEY_SECRET));

  // the phone claiming success means nothing
  assert.equal((await checkPay(at)).bill.paid, false);
  razorpay.pay(started[0].orderId, { status: 'failed' });
  assert.equal((await checkPay(at)).bill.paid, false);

  const paid = razorpay.pay(started[0].orderId);
  const answers = await Promise.all([checkPay(at), checkPay(at), checkPay(at), checkPay(at)]);
  assert.ok(answers.every((a) => a.bill.paid && a.bill.due === 0));
  const payments = await db.payment.findMany({ where: { orderId: at.orderId } });
  assert.equal(payments.length, 1);
  assert.equal(Number(payments[0].amount), 200);
  assert.equal(payments[0].method, 'UPI');
  assert.equal(payments[0].reference, paid.id);
  const saved = (await request(owner, 'GET', `/orders/${at.orderId}`)).data;
  assert.equal(saved.status, 'PAID');
  assert.equal(Number(saved.paidTotal), 200);
  assert.equal(
    (await db.diningTable.findUniqueOrThrow({ where: { id: at.table.id } })).status,
    'AVAILABLE',
  );

  const [notice] = (await alertsAt(at.table)).payments;
  assert.equal(notice.amount, 200);
  assert.equal(notice.problem, null);
  await request(outsider, 'POST', `/online-payments/${notice.id}/seen`, undefined, 404);
  await request(owner, 'POST', `/online-payments/${notice.id}/seen`, undefined, 204);
  assert.equal((await alertsAt(at.table)).payments.length, 0);
});

test('19: a guest who closes the page after paying is found by the staff screens', async () => {
  const at = await billedTable('PAY-2');
  const { orderId } = await startPay(at);
  // this restaurant lets guests pay Razorpay's fee on top
  razorpay.pay(orderId, { status: 'authorized', amount: 20_472 });
  const longAgo = () =>
    db.onlinePayment.update({
      where: { providerOrderId: orderId },
      data: { checkedAt: new Date(Date.now() - 60_000) },
    });
  // while Razorpay is down, staff still get their alerts
  razorpay.state.silent = true;
  await longAgo();
  const asked = Date.now();
  assert.equal((await alertsAt(at.table)).payments.length, 0);
  assert.ok(Date.now() - asked < 5_000);
  razorpay.state.silent = false;
  await longAgo();
  const before = razorpay.calls.captures;
  await Promise.all([alertsAt(at.table), alertsAt(at.table), alertsAt(at.table)]);
  assert.equal(razorpay.calls.captures, before + 1);
  assert.equal((await alertsAt(at.table)).payments.length, 1);
  const saved = (await request(owner, 'GET', `/orders/${at.orderId}`)).data;
  assert.equal(saved.status, 'PAID');
  assert.equal(Number(saved.paidTotal), 200);
});

test('19: money that no longer fits the bill is kept for staff, never lost or doubled', async () => {
  // settled in cash while the guest was paying
  const cash = await billedTable('PAY-3');
  const first = await startPay(cash);
  await request(owner, 'POST', `/orders/${cash.orderId}/payments`, {
    payments: [{ method: 'CASH', amount: 200 }],
  });
  // only approved so far: it is not taken, Razorpay gives it back
  const approved = razorpay.pay(first.orderId, { status: 'authorized' });
  await request(null, 'POST', `/qr/${cash.token}/pay/check`, { guestId: cash.guestId });
  assert.equal(approved.status, 'authorized');
  approved.status = 'captured';
  await request(null, 'POST', `/qr/${cash.token}/pay/check`, { guestId: cash.guestId });
  let [notice] = (await alertsAt(cash.table)).payments;
  assert.match(notice.problem, /already settled/);
  assert.equal(await db.payment.count({ where: { orderId: cash.orderId } }), 1);
  await request(owner, 'POST', `/online-payments/${notice.id}/retry`, undefined, 400);
  await request(owner, 'POST', `/online-payments/${notice.id}/handled`, undefined, 204);
  await request(owner, 'POST', `/online-payments/${notice.id}/handled`, undefined, 409);
  assert.equal((await alertsAt(cash.table)).payments.length, 0);

  // reopened while the guest was paying, then billed again
  const again = await billedTable('PAY-4');
  const { orderId } = await startPay(again);
  await request(owner, 'POST', `/orders/${again.orderId}/reopen`, { reason: 'Wrong dish' });
  razorpay.pay(orderId);
  await db.onlinePayment.update({
    where: { providerOrderId: orderId },
    data: { checkedAt: new Date(Date.now() - 60_000) },
  });
  [notice] = (await alertsAt(again.table)).payments;
  assert.match(notice.problem, /reopened/);
  await request(owner, 'POST', `/orders/${again.orderId}/bill`, {});
  const tries = await Promise.all(
    [1, 2, 3].map(() =>
      request(owner, 'POST', `/online-payments/${notice.id}/retry`, undefined, [204, 400, 409]),
    ),
  );
  assert.ok(tries.some((t) => t.status === 204));
  assert.equal(await db.payment.count({ where: { orderId: again.orderId } }), 1);
  const saved = (await request(owner, 'GET', `/orders/${again.orderId}`)).data;
  assert.equal(saved.status, 'PAID');
});

test('19: a cashier and a guest paying at the same moment never both count', async () => {
  const at = await billedTable('PAY-5');
  const { orderId } = await startPay(at);
  razorpay.pay(orderId);
  await Promise.all([
    checkPay(at),
    request(
      owner,
      'POST',
      `/orders/${at.orderId}/payments`,
      { payments: [{ method: 'CASH', amount: 200 }] },
      [200, 400],
    ),
  ]);
  const saved = (await request(owner, 'GET', `/orders/${at.orderId}`)).data;
  assert.equal(Number(saved.paidTotal), 200);
  assert.equal(await db.payment.count({ where: { orderId: at.orderId } }), 1);

  // keys stay while a guest may be paying
  const paying = await billedTable('PAY-6');
  await startPay(paying);
  await request(owner, 'DELETE', `/outlets/${outletA.id}/razorpay`, undefined, 409);
  await db.onlinePayment.updateMany({
    where: { outletId: outletA.id, status: 'CREATED' },
    data: { createdAt: new Date(Date.now() - 31 * 60_000) },
  });
  await request(owner, 'DELETE', `/outlets/${outletA.id}/razorpay`, undefined, 204);
  assert.equal((await visit(paying.token, paying.guestId)).bill.online, false);
});

test('16: password lockout persists across IPs, API restart, expiry and credential reset', async () => {
  const person = await staff('Password operator');
  await Promise.all(
    Array.from({ length: 10 }, () =>
      request(
        null,
        'POST',
        '/auth/staff-login',
        staffCredentials(person, 'Incorrect-password'),
        401,
      ),
    ),
  );
  let account = await db.user.findUniqueOrThrow({ where: { id: person.id } });
  assert.equal(account.passwordFailures, 5);
  assert.ok(account.passwordLockedAt);
  await stopApi();
  await startApi();
  await request(null, 'POST', '/auth/staff-login', staffCredentials(person), 401);
  await db.user.update({
    where: { id: person.id },
    data: { passwordLockedAt: new Date(Date.now() - 301_000) },
  });
  await staffSession(person);
  account = await db.user.findUniqueOrThrow({ where: { id: person.id } });
  assert.equal(account.passwordFailures, 0);
  assert.equal(account.passwordLockedAt, null);
  await Promise.all(
    Array.from({ length: 5 }, () =>
      request(
        null,
        'POST',
        '/auth/staff-login',
        staffCredentials(person, 'Incorrect-password'),
        401,
      ),
    ),
  );
  await request(owner, 'PATCH', `/staff/${person.id}`, { password });
  await staffSession(person);
  assert.equal(
    (await db.user.findUniqueOrThrow({ where: { id: person.id } })).passwordLockedAt,
    null,
  );
});

test(
  'inbuilt PMS workflows against the real API and PostgreSQL',
  { timeout: process.env.PMS_UI_TEST === '1' ? 360_000 : 120_000 },
  async (t) => {
    await require('./pms-scenarios.cjs')(t, {
      request,
      db,
      owner,
      outsider,
      outletA,
      outletB,
      staff,
      staffSession,
      billedOrder,
      ingredient,
    });
    if (process.env.PMS_UI_TEST === '1') {
      await t.test(
        'hotel browser workflow uses real guest records and payments',
        { timeout: 240_000 },
        async () => {
          await require('./pms-browser.cjs')({ api, webOrigin, owner, billedOrder, loginCode });
        },
      );
    }
  },
);
