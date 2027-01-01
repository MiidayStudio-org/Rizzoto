// A stand-in for api.razorpay.com: the few calls we use, with money that is not real.
const http = require('node:http');
const { randomBytes } = require('node:crypto');

const KEY_ID = 'rzp_test_localOnly1';
const KEY_SECRET = 'localOnlySecret1234';
const AUTH = `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString('base64')}`;

/** port 0 picks a free one. */
async function startRazorpay(port = 0) {
  const orders = new Map();
  const calls = { captures: 0 };
  const state = { silent: false };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    const reply = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const refuse = (status, description) =>
      reply(status, { error: { code: 'BAD_REQUEST_ERROR', description } });
    if (state.silent) return; // never answers
    if (req.headers.authorization !== AUTH) return refuse(401, 'Authentication failed');

    const path = new URL(req.url, 'http://local').pathname;
    if (req.method === 'POST' && path === '/v1/orders') {
      if (!Number.isInteger(body.amount) || body.amount < 100)
        return refuse(400, 'The amount must be at least INR 1.00');
      const order = { id: `order_${randomBytes(7).toString('hex')}`, ...body, payments: [] };
      orders.set(order.id, order);
      return reply(200, { id: order.id, amount: order.amount, status: 'created' });
    }
    if (path === '/v1/orders') return reply(200, { entity: 'collection', count: 0, items: [] });
    const list = path.match(/^\/v1\/orders\/(\w+)\/payments$/);
    if (list && orders.has(list[1]))
      return reply(200, { entity: 'collection', items: orders.get(list[1]).payments });
    const capture = path.match(/^\/v1\/payments\/(\w+)\/capture$/);
    if (capture) {
      const payment = [...orders.values()]
        .flatMap((o) => o.payments)
        .find((p) => p.id === capture[1]);
      if (payment?.status !== 'authorized')
        return refuse(400, 'Payment is not in authorized state');
      payment.status = 'captured';
      calls.captures++;
      return reply(200, payment);
    }
    return refuse(404, 'Not found');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    state,
    orders,
    /** What a guest's UPI app does. */
    pay(orderId, change = {}) {
      const order = orders.get(orderId);
      const payment = {
        id: `pay_${randomBytes(7).toString('hex')}`,
        order_id: orderId,
        amount: order.amount,
        currency: 'INR',
        status: 'captured',
        method: 'upi',
        ...change,
      };
      order.payments.push(payment);
      return payment;
    },
    stop: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

module.exports = { startRazorpay, KEY_ID, KEY_SECRET };
