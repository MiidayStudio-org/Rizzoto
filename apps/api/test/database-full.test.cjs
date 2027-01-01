/*
 * YEH FILE KYA KARTI HAI: Test: database full ho to API 503 deti hai, taaki till order sambhaal kar
 *   rakhe.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - answer: error filter ka diya jawab pakadta hai
 * - status: nakli jawab ka status yaad rakhta hai
 * - json: nakli jawab ka data yaad rakhta hai
 */

const assert = require('node:assert/strict');
const test = require('node:test');
const { Logger } = require('@nestjs/common');
const { AllExceptionsFilter } = require('../dist/common/all-exceptions.filter');

Logger.overrideLogger(false);

function answer(error) {
  const sent = {};
  const res = {
    status(code) {
      sent.status = code;
      return this;
    },
    json(body) {
      sent.body = body;
    },
  };
  const http = {
    getResponse: () => res,
    getRequest: () => ({ method: 'POST', url: '/api/orders' }),
  };
  new AllExceptionsFilter().catch(error, { switchToHttp: () => http });
  return sent;
}

test('a full database answers 503, so tills keep the order and send it again', () => {
  // the message production logged on 31 December 2026
  const full = answer(
    new Error(
      '(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15',
    ),
  );
  assert.equal(full.status, 503);
  assert.match(full.body.message, /busy/);
  assert.equal(answer(new Error('Too many subrequests by single Worker invocation.')).status, 503);
  assert.equal(answer(new Error('anything else')).status, 500);
});
