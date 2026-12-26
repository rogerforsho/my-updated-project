const assert = require('node:assert/strict');
const test = require('node:test');
const { loadTs } = require('./ts-load.cjs');

function load(env, fetchImpl, sent = []) {
  const nodemailer = { createTransport: () => ({ sendMail: async (m) => sent.push(m) }) };
  return loadTs('apps/web/src/lib/email/deliver.ts', { nodemailer: { __esModule: true, default: nodemailer } }, {
    strict: true, globals: { console: { error() {} }, AbortSignal, process: { env }, fetch: fetchImpl },
  }).deliverEmail;
}
const msg = { to: 'a@b.co', subject: 's', html: '<p>x</p>', category: 'c', idempotencyKey: 'k1' };

test('reports not configured when no provider is set', async () => {
  const result = await load({}, async () => assert.fail('no request expected'))(msg);
  assert.equal(result.success, false);
  assert.equal(result.error, 'Email delivery is not configured.');
});

test('uses SMTP when SMTP credentials are set', async () => {
  const sent = [];
  const result = await load({ SMTP_USER: 'u@g.co', SMTP_PASS: 'p' }, async () => assert.fail('no fetch'), sent)(msg);
  assert.equal(result.success, true);
  assert.equal(sent[0].to, 'a@b.co');
  assert.equal(sent[0].from, 'u@g.co');
});
