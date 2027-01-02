/*
 * YEH FILE KYA KARTI HAI: Poori API ka bada test: login, permission, orders, payment, stock, QR aur
 *   hotel, asli database ke saath.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - until: shart poori hone tak rukta hai
 * - request: API ko request bhejkar status check karta hai
 * - loginCode: server ke log se login code nikaalta hai
 * - onboard: test ke liye naya business banata hai
 * - staff: test staff banata hai
 * - staffCredentials: staff ke login ka data deta hai
 * - staffSession: staff ka login karta hai
 * - order: test order banata hai
 * - billedOrder: bill bana hua order deta hai
 * - payment: payment ka data banata hai
 * - openStream: live updates ka connection kholta hai
 * - closeStream: woh connection band karta hai
 * - startApi: test ke liye API server chalata hai
 * - startGateway: nakli WhatsApp gateway chalata hai, taaki asli message kabhi na jaye
 * - stopApi: woh server band karta hai
 * - drawer: khuli cash shift deta hai
 * - onHand: test saaman ka bacha stock deta hai
 * - heard: menu badalne ki kitni khabar aayi, ginta hai
 * - qrTable: QR code wali test table banata hai
 * - guestOrder: guest ke order ka data banata hai
 * - guestState: guest ko dikhne wala order ka haal deta hai
 * - waitingAt: table ke jawab ka intezaar karte orders deta hai
 * - alertsAt: table ke saare alert deta hai
 * - visit: guest ki calls aur bill deta hai
 * - billedTable: aisi table banata hai jiska bill ban chuka ho
 * - call: waiter call ya bill ki request bhejta hai
 * - send: photo upload karta hai
 * - withRole: di hui permissions wala staff banata hai
 * - give: order par discount lagata hai
 * - dineIn: nayi table par order banata hai
 * - ordered: order ki taaza details deta hai
 */

const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const { spawn } = require('node:child_process');
const { randomUUID, randomBytes } = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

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
let webOrigin;
// stands in for the WhatsApp gateway: no test ever reaches the real one
let gateway, gatewayUrl;
const gatewayKey = randomUUID();
const gatewayCalls = [];
let gatewayReply = () => ({ status: 200, body: { ok: true, sent: ['link'], skipped: [] } });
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
      WHATSAPP_URL: gatewayUrl,
      WHATSAPP_API_KEY: gatewayKey,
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

async function startGateway() {
  gateway = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const sent = { path: req.url, key: req.headers['x-api-key'], body: JSON.parse(raw) };
    gatewayCalls.push(sent);
    const { status, body, wait = 0 } = await gatewayReply(sent);
    await new Promise((resolve) => setTimeout(resolve, wait));
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  await new Promise((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  gatewayUrl = `http://127.0.0.1:${gateway.address().port}`;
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
    await startGateway();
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
  gateway.closeAllConnections();
  gateway.close();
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
  const { calls } = (await request(owner, 'GET', `/qr-orders?outletId=${outletA.id}`)).data;
  return { calls: calls.filter((c) => c.table.id === table.id) };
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

test('19: billing hands over each KOT it makes exactly once', async () => {
  const { id } = await order();
  await request(owner, 'PATCH', `/orders/${id}`, { notes: 'Nut allergy' });
  const first = (await request(owner, 'POST', `/orders/${id}/bill`, {})).data;
  assert.equal(first.newKots.length, 1);
  assert.equal(first.newKots[0].items[0].itemName, 'Vegetable thali');
  assert.equal(first.newKots[0].order.notes, 'Nut allergy');
  const again = (await request(owner, 'POST', `/orders/${id}/bill`, {})).data;
  assert.deepEqual(again.newKots, []);
  assert.equal(again.kots.length, 1);

  const sent = (await order()).id;
  await request(owner, 'POST', `/orders/${sent}/kot`, {}, [200, 201]);
  const billed = (await request(owner, 'POST', `/orders/${sent}/bill`, {})).data;
  assert.deepEqual(billed.newKots, [], 'the KOT was printed when it was sent');

  const races = (await order()).id;
  const both = await Promise.all(
    [1, 2].map(() => request(owner, 'POST', `/orders/${races}/bill`, {})),
  );
  assert.equal(both.flatMap((r) => r.data.newKots).length, 1);
});

test('20: discounts above the outlet limit need a manager', async () => {
  const withRole = async (name, permissions) => {
    const made = (await request(owner, 'POST', '/roles', { name, permissions }, 201)).data;
    const person = (
      await request(
        owner,
        'POST',
        '/staff',
        { name, roleId: made.id, password, pin, outletIds: [outletA.id] },
        201,
      )
    ).data;
    return staffSession(person);
  };
  const cashier = await withRole('Cashier 20', ['order.take', 'bill.settle', 'bill.discount']);
  const manager = await withRole('Manager 20', [
    'order.take',
    'bill.settle',
    'bill.discount',
    'bill.void',
  ]);
  const { id } = await order();
  const give = (who, type, value, status = 200) =>
    request(who, 'PUT', `/orders/${id}/discount`, { type, value }, status);

  await give(cashier, 'PERCENT', 10);
  const refused = await give(cashier, 'PERCENT', 10.01, 403);
  assert.match(refused.data.message, /more than 10%/);
  await give(cashier, 'FLAT', 10);
  await give(cashier, 'FLAT', 10.01, 403);
  await give(manager, 'PERCENT', 50);

  await request(owner, 'PATCH', `/outlets/${outletA.id}`, { settings: { maxDiscountPercent: 20 } });
  await give(cashier, 'PERCENT', 20);
  await give(cashier, 'PERCENT', 21, 403);

  // a fixed discount cannot grow past the limit by taking dishes off afterwards
  const extra = (
    await request(
      cashier,
      'POST',
      `/orders/${id}/items`,
      { items: [{ menuItemId: menuItem.id, quantity: 1 }] },
      201,
    )
  ).data.items.at(-1);
  await give(cashier, 'FLAT', 40);
  await request(cashier, 'POST', `/orders/${id}/items/${extra.id}/cancel`, {});
  await request(cashier, 'POST', `/orders/${id}/bill`, {}, 403);
  await give(manager, 'FLAT', 40);
  await request(cashier, 'POST', `/orders/${id}/bill`, {});
  await request(owner, 'PATCH', `/outlets/${outletA.id}`, { settings: { maxDiscountPercent: 10 } });
});

let tableNumber = 0;
async function dineIn(items, extra = {}) {
  const table = (
    await request(
      owner,
      'POST',
      `/outlets/${outletA.id}/tables`,
      { name: `R-${++tableNumber}` },
      201,
    )
  ).data;
  const made = (
    await request(
      owner,
      'POST',
      '/orders',
      { outletId: outletA.id, type: 'DINE_IN', tableId: table.id, ...extra },
      201,
    )
  ).data;
  await request(owner, 'POST', `/orders/${made.id}/items`, { items }, 201);
  return { ...made, table };
}
const ordered = async (id) => (await request(owner, 'GET', `/orders/${id}`)).data;

test('21: service charge is taxed, can be refused, and a printed bill is replaced', async () => {
  const tax = (await request(owner, 'GET', '/menu/tax-groups')).data.find(
    (t) => t.components.reduce((sum, c) => sum + Number(c.rate), 0) === 5,
  );
  const category = (await request(owner, 'GET', '/menu/categories')).data[0];
  const dish = (
    await request(
      owner,
      'POST',
      '/menu/items',
      {
        categoryId: category.id,
        name: 'Taxed dosa',
        foodType: 'VEG',
        basePrice: 1000,
        taxGroupId: tax.id,
      },
      201,
    )
  ).data;
  await request(owner, 'PATCH', `/outlets/${outletA.id}`, {
    settings: { serviceChargePercent: 10 },
  });
  try {
    const { id } = await dineIn([{ menuItemId: dish.id, quantity: 1 }]);
    const first = (await request(owner, 'POST', `/orders/${id}/bill`, {})).data;
    assert.equal(Number(first.serviceCharge), 100);
    assert.equal(Number(first.taxTotal), 55);
    assert.equal(Number(first.grandTotal), 1155);

    await request(outsider, 'PUT', `/orders/${id}/service-charge`, { removed: true }, 404);
    const next = (await request(owner, 'PUT', `/orders/${id}/service-charge`, { removed: true }))
      .data;
    assert.equal(next.status, 'BILLED');
    assert.equal(Number(next.serviceCharge), 0);
    assert.equal(Number(next.grandTotal), 1050);
    assert.notEqual(next.invoice.invoiceNo, first.invoice.invoiceNo);
    await request(owner, 'POST', `/orders/${id}/payments`, payment(1050), [200, 201]);
    await request(owner, 'PUT', `/orders/${id}/service-charge`, { removed: false }, [400, 409]);

    const kept = await dineIn([{ menuItemId: dish.id, quantity: 1 }]);
    await request(owner, 'POST', `/orders/${kept.id}/bill`, {});
    const day = (await db.order.findUniqueOrThrow({ where: { id } })).businessDate
      .toISOString()
      .slice(0, 10);
    const range = `from=${day}&to=${day}&outletId=${outletA.id}`;
    const gst = (await request(owner, 'GET', `/reports/gst-return?${range}`)).data;
    const charge = gst.hsn.find((r) => r.description === 'Service charge');
    assert.equal(charge.taxable, 100);
    assert.equal(charge.rate, 5);
    assert.equal(charge.cgst + charge.sgst, 5);
    const invoices = await db.invoice.findMany({
      where: { outletId: outletA.id, status: 'ISSUED' },
      select: { taxTotal: true },
    });
    const sum = (rows) => Math.round(rows.reduce((a, b) => a + b, 0) * 100) / 100;
    assert.equal(
      sum(gst.hsn.map((r) => r.cgst + r.sgst + r.igst + r.other)),
      sum(invoices.map((i) => Number(i.taxTotal))),
      'the file for the CA has the same tax as the bills',
    );
    const checks = (await request(owner, 'GET', `/reports/checks?${range}`)).data;
    assert.ok(checks.serviceCharge.some((r) => r.amount === 100));
    await request(outsider, 'GET', `/reports/checks?${range}`, undefined, [403, 404]);
  } finally {
    await request(owner, 'PATCH', `/outlets/${outletA.id}`, {
      settings: { serviceChargePercent: 0 },
    });
  }
});

test('22: splitting and joining keep every dish and rupee once', async () => {
  const from = await dineIn([{ menuItemId: menuItem.id, quantity: 3 }]);
  await request(owner, 'POST', `/orders/${from.id}/kot`, {}, [200, 201]);
  const line = (await ordered(from.id)).items[0];
  const body = { id: randomUUID(), items: [{ itemId: line.id, quantity: 1 }] };
  await request(outsider, 'POST', `/orders/${from.id}/split`, body, 404);
  await request(
    owner,
    'POST',
    `/orders/${from.id}/split`,
    { ...body, items: [{ itemId: line.id, quantity: 4 }] },
    400,
  );
  const made = (await request(owner, 'POST', `/orders/${from.id}/split`, body, [200, 201])).data;
  await request(owner, 'POST', `/orders/${from.id}/split`, body, [200, 201]); // the till retries
  assert.equal(Number(made.grandTotal), 100);
  assert.equal(made.table, null);
  assert.equal(Number((await ordered(from.id)).grandTotal), 200);

  // the kitchen has cooked it already: billing the new order must not send it again
  const billed = (await request(owner, 'POST', `/orders/${made.id}/bill`, {})).data;
  assert.deepEqual(billed.newKots, []);

  const other = await dineIn([{ menuItemId: menuItem.id, quantity: 2 }]);
  await request(owner, 'POST', `/orders/${from.id}/merge`, { fromId: made.id }, [400, 409]);
  await request(outsider, 'POST', `/orders/${from.id}/merge`, { fromId: other.id }, 404);
  await request(owner, 'POST', `/orders/${from.id}/merge`, { fromId: from.id }, [400, 409]);
  await request(owner, 'POST', `/orders/${from.id}/merge`, { fromId: other.id }, [200, 201]);
  assert.equal(Number((await ordered(from.id)).grandTotal), 400);
  const gone = await ordered(other.id);
  assert.equal(gone.status, 'VOID');
  assert.equal(Number(gone.grandTotal), 0);
  const free = await db.order.count({
    where: { tableId: other.table.id, status: { in: ['OPEN', 'BILLED'] } },
  });
  assert.equal(free, 0);
});

test('23: reprints are on record, and a bill link shows one bill and no phone number', async () => {
  const phone = '9812312312';
  const billed = await billedOrder(phone);
  await request(owner, 'POST', `/orders/${billed.id}/reprint`, undefined, 204);
  await request(outsider, 'POST', `/orders/${billed.id}/reprint`, undefined, 404);
  const logged = () =>
    db.auditLog.count({ where: { entityId: billed.id, action: 'order.reprint' } });
  assert.equal(await logged(), 1);

  const open = await order();
  await request(owner, 'GET', `/orders/${open.id}/share`, undefined, 400);
  await request(outsider, 'GET', `/orders/${billed.id}/share`, undefined, 404);
  const { url } = (await request(owner, 'GET', `/orders/${billed.id}/share`)).data;
  assert.equal(new URL(url).pathname, '/bill');
  const code = new URL(url).searchParams.get('c');
  const bill = (await request(null, 'GET', `/bill-links/${code}`)).data;
  assert.equal(bill.total, 100);
  assert.ok(!JSON.stringify(bill).includes(phone));
  const [, signature] = code.split('.');
  await request(null, 'GET', `/bill-links/${open.id}.${signature}`, undefined, 404);
  await request(null, 'GET', '/bill-links/nonsense', undefined, 404);
});

test('26: a bill goes out on WhatsApp once, only when staff send it', async () => {
  const phone = '9812312355';
  const billed = await billedOrder(phone);
  const route = `/orders/${billed.id}/share/whatsapp`;
  const outlet = (on) =>
    request(owner, 'PATCH', `/outlets/${billed.outletId}`, { settings: { whatsappBills: on } });
  const finished = (id = billed.id) =>
    until(async () => {
      const { data } = await request(owner, 'GET', `/orders/${id}/share/whatsapp`);
      return data && data.status !== 'SENDING' ? data : null;
    }, 'The message never finished');
  const share = async () => (await request(owner, 'GET', `/orders/${billed.id}/share`)).data;

  // off until the owner turns it on
  assert.equal((await share()).whatsapp, false);
  await request(owner, 'POST', route, { phone }, 400);
  assert.equal((await request(owner, 'GET', '/whatsapp')).data.ready, true);
  await outlet(true);
  assert.equal((await share()).whatsapp, true);

  await request(outsider, 'POST', route, { phone }, 404);
  await request(outsider, 'GET', route, undefined, 404);
  await request(null, 'POST', route, { phone }, 401);
  await request(owner, 'POST', route, { phone: '12345' }, 400);
  await request(owner, 'POST', route, { phone, link: 'https://evil.example' }, [202, 400]);
  await until(async () => {
    const { data } = await request(owner, 'GET', route);
    return !data || data.status !== 'SENDING';
  }, 'Still sending');
  assert.ok(gatewayCalls.every((call) => !JSON.stringify(call.body).includes('evil')));
  const open = await order();
  await request(owner, 'POST', `/orders/${open.id}/share/whatsapp`, { phone }, 400);

  // a slow gateway does not hold up the till, and a double click is one message
  const second = await billedOrder(phone);
  const secondRoute = `/orders/${second.id}/share/whatsapp`;
  gatewayCalls.length = 0;
  gatewayReply = () => ({ status: 200, body: { ok: true, sent: ['link'] }, wait: 1500 });
  const began = Date.now();
  const clicks = await Promise.all(
    [1, 2, 3].map(() => request(owner, 'POST', secondRoute, { phone }, [202, 429])),
  );
  assert.ok(Date.now() - began < 1400, 'Sending held up the response');
  assert.ok(clicks.some((c) => c.data.status === 'SENDING'));
  await request(owner, 'POST', secondRoute, { phone: '9812312388' }, 409);
  const done = await finished(second.id);
  assert.equal(done.status, 'SENT');
  assert.equal(done.to, '2355');
  await request(owner, 'POST', secondRoute, { phone }, 202);
  assert.equal(gatewayCalls.length, 1);
  const [call] = gatewayCalls;
  assert.equal(call.path, '/api/v1/send');
  assert.equal(call.key, gatewayKey);
  assert.equal(call.body.phone, `91${phone}`);
  assert.equal(new URL(call.body.link).pathname, '/bill');
  const invoice = await db.invoice.findFirst({ where: { orderId: second.id } });
  assert.ok(call.body.message.includes(invoice.invoiceNo) && call.body.message.includes('₹100'));
  assert.ok(call.body.message.length <= 800);

  // what the gateway refuses is said plainly, and can be sent again
  const third = await billedOrder(phone);
  const thirdRoute = `/orders/${third.id}/share/whatsapp`;
  for (const [status, body, expected, words] of [
    [400, { ok: false, error: `${phone} is not on WhatsApp` }, 'FAILED', /may not be on WhatsApp/],
    [401, { ok: false, error: 'bad key' }, 'FAILED', /not working/],
    [429, { ok: false, error: 'limit' }, 'FAILED', /few minutes/],
    [503, { ok: false, error: 'not connected' }, 'FAILED', /not working/],
    [504, '<html>proxy</html>', 'UNKNOWN', null],
  ]) {
    gatewayReply = () => ({ status, body });
    await request(owner, 'POST', thirdRoute, { phone }, 202);
    const result = await finished(third.id);
    assert.equal(result.status, expected, `gateway ${status}`);
    if (words) assert.match(result.error, words);
  }
  // no retries of its own
  assert.equal(gatewayCalls.length, 6);

  // sending never touched the bill, and neither key nor number is in the log or the record
  const after = (await request(owner, 'GET', `/orders/${third.id}`)).data;
  assert.equal(after.status, 'BILLED');
  const rows = await db.auditLog.findMany({ where: { action: 'order.whatsapp' } });
  assert.ok(!JSON.stringify(rows).includes(phone));
  assert.ok(!logs.includes(gatewayKey) && !logs.includes(phone));
  await outlet(false);
});

test('24: a customer can be exported and removed, and their sales stay', async () => {
  const phone = '9812312399';
  const running = await order(outletA, phone);
  const { customerId } = await db.order.findUniqueOrThrow({ where: { id: running.id } });
  await request(outsider, 'GET', `/customers/${customerId}/export`, undefined, 404);
  await request(outsider, 'DELETE', `/customers/${customerId}`, undefined, 404);
  const copy = (await request(owner, 'GET', `/customers/${customerId}/export`)).data;
  assert.equal(copy.customer.phone, phone);
  assert.equal(copy.orders.length, 1);

  await request(owner, 'DELETE', `/customers/${customerId}`, undefined, 400);
  await request(owner, 'POST', `/orders/${running.id}/bill`, {});
  await request(owner, 'POST', `/orders/${running.id}/payments`, payment(100), [200, 201]);
  await request(owner, 'DELETE', `/customers/${customerId}`, undefined, 204);
  const left = await db.order.findUniqueOrThrow({
    where: { id: running.id },
    include: { invoices: true },
  });
  assert.equal(Number(left.grandTotal), 100);
  assert.ok(!JSON.stringify(left).includes(phone));
  assert.equal(await db.customer.count({ where: { phone, tenantId: left.tenantId } }), 0);
});

test('25: a menu is imported once, in full or not at all', async () => {
  const row = (name, price, extra) => ({
    category: 'Imported',
    name,
    price,
    foodType: 'VEG',
    ...extra,
  });
  const rows = [
    row('Import tikka', 160, { portion: 'Half' }),
    row('Import tikka', 280, { portion: 'Full' }),
    row('Import soup', 90),
  ];
  const first = (await request(owner, 'POST', '/menu/import', { rows }, [200, 201])).data;
  assert.equal(first.added, 2);
  const again = (await request(owner, 'POST', '/menu/import', { rows }, [200, 201])).data;
  assert.equal(again.added, 0);
  assert.equal(again.skipped.length, 2);
  const tikka = (await request(owner, 'GET', '/menu/items')).data.find(
    (i) => i.name === 'Import tikka',
  );
  assert.deepEqual(tikka.variants.map((v) => Number(v.price)).sort(), [160, 280]);
  const foreign = (await request(outsider, 'GET', '/menu/tax-groups')).data[0];
  await request(
    owner,
    'POST',
    '/menu/import',
    { rows: [row('Import foreign', 50, { taxGroupId: foreign.id })] },
    [400, 404],
  );
  await request(owner, 'POST', '/menu/import', { rows: [row('Bad', -1)] }, 400);
  const waiter = await staffSession(await staff('Import waiter'));
  await request(waiter, 'POST', '/menu/import', { rows }, 403);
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
