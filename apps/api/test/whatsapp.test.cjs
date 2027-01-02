/*
 * YEH FILE KYA KARTI HAI: Test: WhatsApp gateway ke jawab sahi samjhe jaate hain, aur galat settings
 *   se API band nahi hoti. Asli gateway ko kabhi nahi chhuta.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - service: di hui settings ke saath WhatsappService banata hai
 */

const assert = require('node:assert/strict');
const { afterEach, test } = require('node:test');
const { validateEnv } = require('../dist/config');
const { WhatsappService } = require('../dist/whatsapp/whatsapp.service');

const env = { WHATSAPP_URL: 'https://gateway.test', WHATSAPP_API_KEY: 'test-key' };
const service = (values = env) => {
  const made = new WhatsappService({ get: (name) => values[name] });
  made.logger.warn = () => {};
  return made;
};
const body = { phone: '919876543210', message: 'Your bill', link: 'https://rizzoto.test/bill' };
const realFetch = globalThis.fetch;
afterEach(() => void (globalThis.fetch = realFetch));

test('sending needs both the address and the key', () => {
  assert.equal(service().ready, true);
  assert.equal(service({}).ready, false);
  assert.equal(service({ WHATSAPP_URL: env.WHATSAPP_URL }).ready, false);
});

test('a bad gateway address turns sending off and the API still starts', (t) => {
  t.mock.method(console, 'warn', () => {});
  const base = { DATABASE_URL: 'x', OTP_SECRET: 'y' };
  assert.equal(validateEnv({ ...base }).WHATSAPP_URL, undefined);
  assert.equal(validateEnv({ ...base, ...env }).WHATSAPP_URL, env.WHATSAPP_URL);
  for (const url of ['whatsapp', 'http://gateway.test', 'file:///etc/passwd'])
    assert.equal(validateEnv({ ...base, WHATSAPP_URL: url }).WHATSAPP_URL, '');
});

test('only a clear answer counts as sent or not sent', async () => {
  const answers = [
    [200, { ok: true, sent: ['link'] }, 'SENT'],
    [200, { ok: true, sent: [], skipped: ['link'] }, 'UNKNOWN'],
    [302, {}, 'FAILED'],
    [403, { ok: false }, 'FAILED'],
    [502, { ok: false }, 'FAILED'],
    [502, {}, 'UNKNOWN'],
    [524, {}, 'UNKNOWN'],
    [530, {}, 'FAILED'],
  ];
  for (const [status, data, expected] of answers) {
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.redirect, 'manual');
      return { status, json: async () => data };
    };
    assert.equal((await service().send(body)).status, expected, String(status));
  }
});

test('a timeout is not sent again and is not called a failure', async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new DOMException('timed out', 'TimeoutError');
  };
  assert.deepEqual(await service().send(body), { status: 'UNKNOWN' });
  assert.equal(calls, 1);
});

test('only a few messages wait at once', () => {
  const whatsapp = service();
  const places = [whatsapp.reserve(), whatsapp.reserve(), whatsapp.reserve()];
  assert.ok(places.every(Boolean));
  assert.equal(whatsapp.reserve(), null);
  places[0]();
  assert.ok(whatsapp.reserve());
});
