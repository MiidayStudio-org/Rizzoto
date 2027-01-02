/*
 * YEH FILE KYA KARTI HAI: Test: Cloudflare Worker wali API sahi chalti hai ya nahi.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - request: API ko request bhejta hai
 * - post: data bhejkar status check karta hai
 */

const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const http = require('node:http');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { hotelToday, hotelDate, hotelDateKey, addHotelDays } = require('@pos/shared');

// Real workerd + PostgreSQL only. Refuse production targets.
const databaseUrl = process.env.SECURITY_DATABASE_URL;
const base = process.env.WORKERS_TEST_URL || 'http://127.0.0.1:8790';
if (!databaseUrl)
  throw new Error('Set SECURITY_DATABASE_URL to an isolated local rizzoto_security database');
const database = new URL(databaseUrl);
if (
  !['localhost', '127.0.0.1'].includes(database.hostname) ||
  database.pathname !== '/rizzoto_security' ||
  !['localhost', '127.0.0.1'].includes(new URL(base).hostname)
)
  throw new Error(
    'Workers tests must only use a local runtime and local rizzoto_security database',
  );
const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
const run = randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
const password = `Hotel-${randomBytes(16).toString('hex')}`;
// Simulate Cloudflare's trusted header in this localhost-only harness. This
// header is supplied by Cloudflare, not by a browser, on the deployed endpoint.
const testIp = `198.18.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
const tenants = [];
const accounts = [];
let owner, cookie, createdStaff;

async function request(method, route, body, session = cookie, extraHeaders = {}) {
  const response = await fetch(`${base}/api${route}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'cf-connecting-ip': testIp,
      ...(session && { cookie: session }),
      ...extraHeaders,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const raw = await response.text();
  return {
    status: response.status,
    data: raw ? JSON.parse(raw) : null,
    cookie: response.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; '),
  };
}

before(async () => {
  assert.equal((await request('GET', '/health')).status, 200);
  for (let i = 0; i < 2; i++) {
    const tenant = await db.tenant.create({
      data: {
        name: `Workers hotel ${i} ${run}`,
        businessCode: `W${i}${run}`,
        businessType: 'RESTAURANT',
        email: `worker-${i}-${run}@example.test`,
        phone: '9876543210',
      },
    });
    tenants.push(tenant.id);
    const role = await db.role.create({
      data: { tenantId: tenant.id, name: 'Owner', permissions: [] },
    });
    const outlet = await db.outlet.create({
      data: { tenantId: tenant.id, name: 'Main', code: 'MAIN' },
    });
    const user = await db.user.create({
      data: {
        tenantId: tenant.id,
        roleId: role.id,
        employeeCode: 'OWNER',
        name: 'Test hotel owner',
        isOwner: true,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
    const token = randomBytes(32).toString('hex');
    await db.session.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        tokenHash: createHash('sha256').update(token).digest('hex'),
        expiresAt: new Date(Date.now() + 3600000),
      },
    });
    accounts.push({ tenant, role, outlet, user, cookie: `pos_session=${token}` });
  }
  owner = accounts[0];
  cookie = owner.cookie;
});

after(async () => {
  for (const tenantId of tenants) {
    const hotel = { property: { tenantId } };
    await db.hotelFolioEntry.deleteMany({ where: { reservation: hotel } });
    await db.hotelReservation.deleteMany({ where: hotel });
    await db.hotelGuest.deleteMany({ where: hotel });
    await db.hotelRoom.deleteMany({ where: hotel });
    await db.hotelRoomType.deleteMany({ where: hotel });
    await db.hotelDayClosing.deleteMany({ where: hotel });
    await db.hotelProperty.deleteMany({ where: { tenantId } });
    await db.orderItem.deleteMany({ where: { tenantId } });
    await db.kot.deleteMany({ where: { tenantId } });
    await db.order.deleteMany({ where: { tenantId } });
    await db.diningTable.deleteMany({ where: { tenantId } }); // and its QR code and requests
    await db.menuItem.deleteMany({ where: { tenantId } });
    await db.menuCategory.deleteMany({ where: { tenantId } });
    await db.shift.deleteMany({ where: { tenantId } });
    await db.auditLog.deleteMany({ where: { tenantId } });
    await db.session.deleteMany({ where: { tenantId } });
    await db.userOutlet.deleteMany({ where: { tenantId } });
    await db.user.deleteMany({ where: { tenantId } });
    await db.role.deleteMany({ where: { tenantId } });
    await db.outlet.deleteMany({ where: { tenantId } });
    await db.tenant.delete({ where: { id: tenantId } });
  }
  await db.$disconnect();
});

test('concurrent requests keep their database and tenant scopes separate', async () => {
  const responses = await Promise.all(
    Array.from({ length: 16 }, (_, i) =>
      request('GET', '/auth/me', undefined, accounts[i % 2].cookie),
    ),
  );
  responses.forEach((response, i) => {
    assert.equal(response.status, 200, JSON.stringify(response.data));
    assert.equal(response.data.business.id, accounts[i % 2].tenant.id);
  });
});

test('real bcrypt comparison and interactive SQL transaction create a valid session', async () => {
  const response = await request(
    'POST',
    '/auth/staff-login',
    {
      businessCode: owner.tenant.businessCode,
      employeeCode: 'OWNER',
      password,
    },
    null,
  );
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.match(response.cookie, /pos_session=/);
  assert.equal((await request('GET', '/auth/me', undefined, response.cookie)).status, 200);
});

test('staff creation hashes password and PIN inside the private API object', async () => {
  const response = await request('POST', '/staff', {
    name: 'Reception test',
    roleId: owner.role.id,
    password,
    pin: '638291',
    outletIds: [owner.outlet.id],
  });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  createdStaff = await db.user.findUniqueOrThrow({ where: { id: response.data.id } });
  assert.equal(await bcrypt.compare(password, createdStaff.passwordHash), true);
  assert.equal(await bcrypt.compare('638291', createdStaff.pinHash), true);
  assert.match(createdStaff.passwordHash, /^\$2[aby]\$10\$/);
});

test('live polling rechecks tenant access and never exposes other outlets', async () => {
  assert.deepEqual((await request('GET', '/events/transport')).data, {
    transport: 'poll',
    interval: 5000,
  });
  assert.equal((await request('GET', `/events/poll?outletId=${owner.outlet.id}`)).status, 200);
  assert.equal(
    (await request('GET', `/events/poll?outletId=${accounts[1].outlet.id}`)).status,
    404,
  );
  assert.equal((await request('GET', '/events/poll?outletId=invalid')).status, 400);
});

test('wrong passwords update the real account counter; parallel failures lock it', async () => {
  const responses = await Promise.all(
    Array.from({ length: 5 }, () =>
      request(
        'POST',
        '/auth/staff-login',
        {
          businessCode: owner.tenant.businessCode,
          employeeCode: createdStaff.employeeCode,
          password: 'wrong-password',
        },
        null,
      ),
    ),
  );
  assert.ok(
    responses.every((r) => r.status === 401),
    JSON.stringify(responses),
  );
  const user = await db.user.findUniqueOrThrow({ where: { id: createdStaff.id } });
  assert.equal(user.passwordFailures, 5);
  assert.ok(user.passwordLockedAt);
});

test('edit forms keep their nested and trimming rules in the Worker bundle', async () => {
  // a valid edit of an unknown dish must get as far as "not found"
  const edit = await request('PATCH', `/menu/items/${randomUUID()}`, {
    name: '  Dal Makhani ',
    variants: [
      { name: 'Half', price: 180 },
      { name: 'Full', price: 290 },
    ],
  });
  assert.equal(edit.status, 404, JSON.stringify(edit.data));
});

test('a burst from one session spills over to other API objects and all succeed', async () => {
  // Well past MAX_ACTIVE (15). Not more: without Hyperdrive's pool every request
  // opens its own connections, and local Postgres stops at 100.
  const answers = await Promise.all(Array.from({ length: 40 }, () => request('GET', '/auth/me')));
  assert.deepEqual([...new Set(answers.map((a) => a.status))], [200]);
});

test('a guest orders by QR without signing in and the till is told at once', async () => {
  const outletId = owner.outlet.id;
  const table = (await request('POST', `/outlets/${outletId}/tables`, { name: `QR-${run}` })).data;
  const codes = await request('POST', `/outlets/${outletId}/qr-codes`);
  assert.equal(codes.status, 200, JSON.stringify(codes.data));
  const token = new URL(codes.data.find((c) => c.table.id === table.id).url).searchParams.get('c');
  const category = (await request('POST', '/menu/categories', { name: `QR ${run}` })).data;
  const dish = await request('POST', '/menu/items', {
    categoryId: category.id,
    name: `Thali ${run}`,
    foodType: 'VEG',
    basePrice: 150,
  });
  assert.equal(dish.status, 201, JSON.stringify(dish.data));

  const before = (await request('GET', `/events/poll?outletId=${outletId}`)).data;
  const order = {
    id: randomUUID(),
    guestId: randomUUID(),
    items: [{ menuItemId: dish.data.id, quantity: 2, notes: ' less spicy ' }],
  };
  const sent = await request('POST', `/qr/${token}/orders`, order, null);
  assert.equal(sent.status, 201, JSON.stringify(sent.data));
  let after;
  for (let i = 0; i < 20 && (!after || after.qr === before.qr); i++) {
    await new Promise((done) => setTimeout(done, 50));
    after = (await request('GET', `/events/poll?outletId=${outletId}`)).data;
  }
  assert.notEqual(after.qr, before.qr);

  const waiting = (await request('GET', `/qr-orders?outletId=${outletId}`)).data.requests;
  assert.equal(waiting.find((r) => r.id === order.id).lines[0].notes, 'less spicy');
  const accepted = await request('POST', `/qr-orders/${order.id}/accept`);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.data));
  const state = await request('GET', `/qr/${token}/orders?ids=${order.id}`, undefined, null);
  assert.equal(state.data[0].status, 'ACCEPTED');
  assert.equal(state.data[0].lines[0].status, 'SENT');

  // the photo comes out of the Worker byte for byte
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(90_000)]);
  const photo = await request('PUT', `/menu/items/${dish.data.id}/photo`, {
    data: jpeg.toString('base64'),
  });
  assert.equal(photo.status, 200, JSON.stringify(photo.data));
  const shown = await fetch(`${base}${photo.data.imageUrl}`);
  assert.equal(shown.headers.get('content-type'), 'image/jpeg');
  assert.match(shown.headers.get('cache-control'), /immutable/);
  assert.deepEqual(Buffer.from(await shown.arrayBuffer()), jpeg);

  const call = await request(
    'POST',
    `/qr/${token}/calls`,
    { guestId: order.guestId, kind: 'WAITER' },
    null,
  );
  assert.equal(call.data.calls.WAITER, 'WAITING');
  const { calls } = (await request('GET', `/qr-orders?outletId=${outletId}`)).data;
  assert.equal((await request('POST', `/table-calls/${calls[0].id}/done`)).status, 204);
});

test('a bill is sent on WhatsApp after the response, with its own database connection', async () => {
  // .dev.vars points WHATSAPP_URL here
  const calls = [];
  const gateway = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    calls.push({ key: req.headers['x-api-key'], body: JSON.parse(raw) });
    await new Promise((resolve) => setTimeout(resolve, 7000));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, sent: ['link'], skipped: [] }));
  });
  await new Promise((resolve) => gateway.listen(8791, '127.0.0.1', resolve));
  try {
    const { tenant, outlet, user } = owner;
    await db.outlet.update({
      where: { id: outlet.id },
      data: { settings: { ...outlet.settings, whatsappBills: true } },
    });
    const day = new Date(new Date().toISOString().slice(0, 10));
    const order = await db.order.create({
      data: {
        tenantId: tenant.id,
        outletId: outlet.id,
        orderNo: `WA-${run}`,
        businessDate: day,
        type: 'COUNTER',
        status: 'BILLED',
        createdById: user.id,
        grandTotal: 1187,
      },
    });
    await db.invoice.create({
      data: {
        tenantId: tenant.id,
        outletId: outlet.id,
        orderId: order.id,
        invoiceNo: `WA/${run}`,
        series: 'WA',
        financialYear: '26-27',
        businessDate: day,
        subtotal: 1187,
        discountTotal: 0,
        serviceCharge: 0,
        taxTotal: 0,
        roundOff: 0,
        grandTotal: 1187,
      },
    });
    const route = `/orders/${order.id}/share/whatsapp`;
    const began = Date.now();
    const started = await request('POST', route, { phone: '9812312312' });
    assert.equal(started.status, 202, JSON.stringify(started.data));
    assert.equal(started.data.status, 'SENDING');
    assert.ok(Date.now() - began < 6000);
    let last;
    for (let i = 0; i < 40; i++) {
      last = (await request('GET', route)).data;
      if (last.status !== 'SENDING') break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.equal(last.status, 'SENT');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.phone, '919812312312');
    assert.ok(calls[0].key);
  } finally {
    gateway.closeAllConnections();
    gateway.close();
    await db.invoice.deleteMany({ where: { invoiceNo: `WA/${run}` } });
    await db.auditLog.deleteMany({
      where: { action: 'order.whatsapp', tenantId: { in: tenants } },
    });
  }
});

test('outlet invalidations are visible to a different session and API shard', async () => {
  const before = (await request('GET', `/events/poll?outletId=${owner.outlet.id}`)).data;
  const shift = await request('POST', '/shifts', { outletId: owner.outlet.id, openingCash: 500 });
  assert.equal(shift.status, 201, JSON.stringify(shift.data));
  const token = randomBytes(32).toString('hex');
  await db.session.create({
    data: {
      tenantId: owner.tenant.id,
      userId: owner.user.id,
      tokenHash: createHash('sha256').update(token).digest('hex'),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  let changed = false;
  for (let attempt = 0; attempt < 10; attempt++) {
    const response = await request(
      'GET',
      `/events/poll?outletId=${owner.outlet.id}`,
      undefined,
      `pos_session=${token}`,
    );
    assert.equal(response.status, 200);
    if (response.data.shift && response.data.shift !== before.shift) {
      changed = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(changed, 'Shared shift invalidation did not reach another session');
});

test('PMS reservations, row locking, billing and checkout work in workerd', async () => {
  async function post(route, body, status = 201) {
    const response = await request('POST', route, body);
    assert.equal(response.status, status, JSON.stringify(response.data));
    return response.data;
  }
  const property = await post('/pms/properties', {
    outletId: owner.outlet.id,
    name: 'Workers test hotel',
  });
  const root = `/pms/${property.id}`;
  const type = await post(`${root}/room-types`, {
    name: 'Standard',
    capacity: 2,
    nightlyRate: 1000,
    taxPercent: 5,
  });
  const room = await post(`${root}/rooms`, { roomTypeId: type.id, number: '101' });
  const arrival = hotelToday('Asia/Kolkata');
  const booking = {
    roomId: room.id,
    arrival,
    departure: hotelDateKey(addHotelDays(hotelDate(arrival), 1)),
    guests: 1,
    guestName: 'Runtime test guest',
    phone: '9876543210',
  };
  const competing = await Promise.all(
    [0, 1].map(() => request('POST', `${root}/reservations`, { ...booking, id: randomUUID() })),
  );
  assert.deepEqual(competing.map((r) => r.status).sort(), [201, 409]);
  const stay = competing.find((r) => r.status === 201).data;
  const account = `${root}/reservations/${stay.id}`;
  await post(`${account}/check-in`);
  const unpaid = await request('POST', `${account}/check-out`);
  assert.equal(unpaid.status, 400);
  const payment = {
    id: randomUUID(),
    kind: 'PAYMENT',
    amount: 1050,
    method: 'CASH',
    description: 'Cash collected at reception',
  };
  await post(`${account}/entries`, payment);
  await post(`${account}/entries`, payment);
  assert.equal(
    await db.hotelFolioEntry.count({ where: { reservationId: stay.id, kind: 'PAYMENT' } }),
    1,
  );
  await post(`${account}/check-out`);
  assert.equal((await db.hotelRoom.findUniqueOrThrow({ where: { id: room.id } })).status, 'DIRTY');
});

test('the public endpoint cannot invoke the private cleanup job', async () => {
  const response = await request('GET', '/auth/me', undefined, cookie, {
    'x-rizzoto-internal-job': 'cleanup',
  });
  assert.equal(response.status, 200);
  assert.equal(response.data.user.id, owner.user.id);
});

test('scheduled cleanup removes expired records from the real database', async () => {
  const expired = await db.otpCode.create({
    data: {
      email: `cleanup-${run}@example.test`,
      codeHash: 'expired-test-record',
      createdAt: new Date(Date.now() - 2 * 86400000),
      expiresAt: new Date(Date.now() - 86400000),
    },
  });
  try {
    const response = await fetch(`${base}/cdn-cgi/local/scheduled`, {
      signal: AbortSignal.timeout(15_000),
    });
    assert.equal(response.status, 200);
    // The scheduled handler uses waitUntil, so completion can follow the response.
    for (let attempt = 0; attempt < 30; attempt++) {
      if (!(await db.otpCode.findUnique({ where: { id: expired.id } }))) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.fail('Scheduled cleanup did not remove the expired OTP');
  } finally {
    await db.otpCode.deleteMany({ where: { id: expired.id } });
  }
});

test('legacy desktop SSE completes without holding an idle database connection', async () => {
  const response = await fetch(`${base}/api/events?outletId=${owner.outlet.id}`, {
    headers: { cookie, 'cf-connecting-ip': testIp },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /ping/);
});

test('distributed login limit rejects attempts despite spoofed forwarding headers', async () => {
  const statuses = [];
  for (let i = 0; i < 7; i++)
    statuses.push(
      (
        await request(
          'POST',
          '/auth/staff-login',
          {
            businessCode: `MISSING${run}`,
            employeeCode: 'NONE',
            password: 'wrong-password',
          },
          null,
          { 'x-forwarded-for': `198.51.100.${i + 1}` },
        )
      ).status,
    );
  assert.ok(statuses.includes(429), JSON.stringify(statuses));
});

test('revoked sessions lose live polling and authenticated API access', async () => {
  assert.equal((await request('POST', '/auth/logout', {})).status, 200);
  assert.equal((await request('GET', '/auth/me')).status, 401);
  assert.equal((await request('GET', `/events/poll?outletId=${owner.outlet.id}`)).status, 401);
});
