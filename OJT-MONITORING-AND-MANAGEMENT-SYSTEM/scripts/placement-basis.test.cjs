const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadTs } = require('./ts-load.cjs');

const audits = [];
const { checkPlacementBasis, recordPlacementDeviation, enforcePlacementBasis } = loadTs(path.join(__dirname, '..', 'apps/web/src/lib/placement-basis.ts'), {
  '@/src/lib/audit': { recordAuditEvent: async e => { audits.push(e); } },
});

const form = { company_name: 'ABC Corporation', address: 'x', supervisor_name: 'Juan Dela Cruz', position: 'Mgr', supervisor_email: 'juan@abc.com', supervisor_number: '09171234567' };
// Tiny stand-in for the Supabase client: each table answers any select/eq chain with its rows.
function client({ reports = [], company = { company_name: 'ABC Corp.' }, supervisor = { supervisor_id: 's', users: { full_name: 'Juan Dela Cruz', email: 'juan@abc.com' } }, reportsError = null } = {}) {
  const rows = { reports, companies: company, supervisors: supervisor };
  return { from: table => { const q = { select: () => q, eq: () => q,
    maybeSingle: async () => ({ data: rows[table], error: null }),
    then: resolve => resolve({ data: rows[table], error: table === 'reports' ? reportsError : null }) }; return q; } };
}
const approved = details => ({ report_type: 'OJT Placement Form', details, submission_date: '2026-12-01' });

test('no approved Placement Form means nothing to compare and never blocks', async () => {
  for (const reports of [[], [approved(null)], [{ report_type: 'Endorsement Letter', details: null }]]) {
    const r = await checkPlacementBasis(client({ reports }), 'st', 'c', 's');
    assert.deepEqual(r, { ok: true, differences: [], details: null });
  }
});

test('placement that matches the form passes without a reason', async () => {
  const r = await checkPlacementBasis(client({ reports: [approved(form)] }), 'st', 'c', 's');
  assert.equal(r.ok, true); assert.deepEqual(r.differences, []);
});

test('a different company or supervisor is refused until a reason of 10+ characters is given', async () => {
  const other = client({ reports: [approved(form)], supervisor: { supervisor_id: 's', users: { full_name: 'Pedro', email: 'p@x.com' } } });
  for (const reason of [undefined, '', '   too short ']) {
    const r = await checkPlacementBasis(other, 'st', 'c', 's', reason);
    assert.equal(r.ok, false); assert.equal(r.error.code, 'VALIDATION_FAILURE'); assert.match(r.error.message, /Supervisor/);
  }
  const ok = await checkPlacementBasis(other, 'st', 'c', 's', 'Student moved to the Makati branch.');
  assert.equal(ok.ok, true); assert.equal(ok.differences.length, 1);
  await recordPlacementDeviation('coord', 'st', ok, 'Student moved to the Makati branch.');
  assert.equal(audits.at(-1).action, 'PLACEMENT_DEVIATION_REASON');
  assert.equal(audits.at(-1).details.reason, 'Student moved to the Makati branch.');
});

test('a consistent placement writes no deviation record, and a lookup error fails closed', async () => {
  const before = audits.length;
  await recordPlacementDeviation('coord', 'st', { ok: true, differences: [], details: form }, undefined);
  assert.equal(audits.length, before);
  const r = await checkPlacementBasis(client({ reportsError: { message: 'boom' } }), 'st', 'c', 's');
  assert.equal(r.ok, false); assert.equal(r.error.code, 'SERVER_FAILURE');
});

test('enforcePlacementBasis refuses without a reason and audits once with one', async () => {
  const other = client({ reports: [approved(form)], supervisor: { supervisor_id: 's', users: { full_name: 'Pedro', email: 'p@x.com' } } });
  const before = audits.length;
  assert.equal((await enforcePlacementBasis(other, 'coord', 'st', 'c', 's')).ok, false);
  assert.equal(audits.length, before);
  assert.equal((await enforcePlacementBasis(other, 'coord', 'st', 'c', 's', 'Student moved to the Makati branch.')).ok, true);
  assert.equal(audits.length, before + 1);
});
