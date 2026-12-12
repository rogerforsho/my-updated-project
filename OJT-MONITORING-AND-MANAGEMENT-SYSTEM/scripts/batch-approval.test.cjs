const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const web = path.resolve(__dirname, '../apps/web');
const mod = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync(path.join(web, 'src/lib/batch-approval.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  { exports: mod },
);
const { summarizeBatchApproval, batchApprovalMessages } = mod;

const ok = (data = null) => ({ status: 'fulfilled', value: { data, error: null } });
const fail = (message) => ({ status: 'fulfilled', value: { data: null, error: { message } } });
const thrown = { status: 'rejected', reason: new Error('boom') };
const messages = (results) => batchApprovalMessages(summarizeBatchApproval(results), results.length);

test('0 of 1 approved shows the reason and no success banner', () => {
  const m = messages([fail('The student must confirm their email before OJT Coordinator approval.')]);
  assert.equal(m.success, '');
  assert.match(m.error, /1 of 1 could not be approved: The student must confirm their email/);
});

test('a mixed batch reports both the approved count and the reasons', () => {
  const m = messages([ok(), fail('Student is outside your department.'), fail('Student is outside your department.')]);
  assert.match(m.success, /^Approved 1 of 3 registrations/);
  assert.match(m.error, /^2 of 3 could not be approved: Student is outside your department\.$/);
});

test('a thrown request is counted as a failure with a reason', () => {
  const m = messages([thrown]);
  assert.equal(m.success, '');
  assert.match(m.error, /could not be approved: .+/);
});

test('a fully approved batch only warns about missing advisors', () => {
  const m = messages([ok({ advisorError: 'x' }), ok()]);
  assert.match(m.success, /^Approved 2 of 2/);
  assert.match(m.error, /^1 approved student\(s\) have no advisor yet/);
  assert.equal(messages([ok(), ok()]).error, '');
});

test('the approvals list is replaced by Retry only when loading failed, not when an action failed', () => {
  const source = fs.readFileSync(path.join(web, 'app/(dashboard)/coordinator/approvals/page.tsx'), 'utf8');
  assert.match(source, /\) : loadError \? \(/, 'Retry branch is driven by loadError');
  assert.doesNotMatch(source, /\) : error \? \(/, 'action errors must not hide the list');
});
