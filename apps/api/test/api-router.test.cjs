/*
 * YEH FILE KYA KARTI HAI: Tests: requests kai API objects mein sahi bantti hain ya nahi.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - objects: nakli API objects banata hai
 * - stub: ek nakli object deta hai
 * - send: ek test request bhejta hai
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { Admission, MAX_ACTIVE, routeToApi } = require('../dist/platform/api-router');

function objects() {
  const shards = new Map();
  const stub = (n) => {
    if (!shards.has(n))
      shards.set(n, { admission: new Admission(), active: 0, peak: 0, handled: [] });
    const shard = shards.get(n);
    return {
      fetch: (request) =>
        shard.admission.run(async () => {
          shard.peak = Math.max(shard.peak, ++shard.active);
          await new Promise((done) => setTimeout(done, 20));
          shard.handled.push(await request.text());
          shard.active--;
          return new Response('done', { status: 201 });
        }),
    };
  };
  return { shards, stub };
}

const send = (stub, body) => {
  const headers = new Headers({ 'content-length': String(body.length) });
  const request = new Request('http://api.test/api/orders', { method: 'POST', headers, body });
  return routeToApi(request, headers, 3, stub);
};

test('60 requests from one till spread out, each handled exactly once', async () => {
  const { shards, stub } = objects();
  const bodies = Array.from({ length: 60 }, (_, i) => `order-${i}`);
  const answers = await Promise.all(bodies.map((body) => send(stub, body)));
  assert.deepEqual([...new Set(answers.map((a) => a.status))], [201]);
  const handled = [...shards.values()].flatMap((s) => s.handled);
  assert.deepEqual(handled.sort(), bodies.sort());
  for (const shard of shards.values()) assert.ok(shard.peak <= MAX_ACTIVE);
});

test('normal traffic stays on its own object', async () => {
  const { shards, stub } = objects();
  await Promise.all(Array.from({ length: MAX_ACTIVE }, (_, i) => send(stub, `${i}`)));
  assert.deepEqual([...shards.keys()], [3]);
});

test('when every object is full the answer is a clear 503', async () => {
  const full = new Response(null, { status: 503, headers: { 'x-rizzoto-turned-away': '1' } });
  const answer = await send(() => ({ fetch: async () => full.clone() }), 'order');
  assert.equal(answer.status, 503);
  assert.match((await answer.json()).message, /busy/);
});
