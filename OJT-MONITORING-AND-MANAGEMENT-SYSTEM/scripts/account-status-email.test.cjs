const assert = require('node:assert/strict');
const test = require('node:test');
const { loadTs } = require('./ts-load.cjs');

function load(sent) {
  return loadTs('apps/web/src/lib/email/send-account-status.ts', {
    './deliver': { deliverEmail: async (message) => { sent.push(message); return { success: true }; } },
  }).sendAccountStatusEmail;
}

test('approved account email uses the CdM visual system', async () => {
  const sent = [];
  await load(sent)({ to: 'student@example.test', fullName: 'Ana Cruz', status: 'active' });

  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /#092E1D/);
  assert.match(sent[0].html, /#F4F6F2/);
  assert.match(sent[0].html, /Account Approved/);
  assert.match(sent[0].html, /Sign In Via Mobile App/);
});

test('changes-needed email preserves escaped review feedback', async () => {
  const sent = [];
  await load(sent)({
    to: 'student@example.test',
    fullName: '<Ana>',
    status: 'rejected',
    reason: 'Use <strong>one</strong> file & retry',
  });

  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /Changes Needed/);
  assert.match(sent[0].html, /Your registration needs changes\./);
  assert.match(sent[0].html, /&lt;Ana&gt;/);
  assert.match(sent[0].html, /Use &lt;strong&gt;one&lt;\/strong&gt; file &amp; retry/);
  assert.doesNotMatch(sent[0].html, /<strong>one<\/strong> file & retry/);
});
