// Advisor role wiring (ADR 0013): actor resolution, ownership, and the route guards.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const trusted = (role, user = true) => (user
  ? { supabase: {}, user: { id: 'a1' }, profile: { role } }
  : { supabase: {}, user: null, profile: null });

test('resolveAdvisor allows only an Advisor', async () => {
  const { resolveAdvisor } = await import('../apps/web/src/lib/actor-access.ts');
  assert.equal(resolveAdvisor(trusted('Advisor')).authorized, true);
  for (const t of [trusted('', false), trusted('Student'), trusted('Supervisor'), trusted('Coordinator'), trusted('Admin')]) {
    assert.equal(resolveAdvisor(t).authorized, false);
  }
});

test('no other actor resolver admits an Advisor', async () => {
  const { resolveCoordinator, resolveSuperAdmin } = await import('../apps/web/src/lib/actor-access.ts');
  const scope = async () => ({ department: 'ICS', departments: ['ICS'], error: null });
  assert.equal((await resolveCoordinator(trusted('Advisor'), scope)).authorized, false);
  assert.equal(resolveSuperAdmin(trusted('Advisor')).authorized, false);
});

test('advisorOwnsStudent needs an active link for this advisor and student', async () => {
  const { advisorOwnsStudent } = await import('../apps/web/src/lib/advisor-actor.ts');
  const links = [
    { advisor_user_id: 'a1', student_id: 's1', ended_at: null },
    { advisor_user_id: 'a1', student_id: 's2', ended_at: '2026-12-01' },
  ];
  const db = { from() {
    const eq = {}; let activeOnly = false;
    const q = {
      select: () => q, limit: () => q,
      eq: (k, v) => { eq[k] = v; return q; },
      is: (k, v) => { if (k === 'ended_at' && v === null) activeOnly = true; return q; },
      maybeSingle: async () => ({ data: links.find(l => Object.entries(eq).every(([k, v]) => l[k] === v) && (!activeOnly || l.ended_at === null)) ?? null }),
    };
    return q;
  } };
  assert.equal(await advisorOwnsStudent(db, 'a1', 's1'), true);
  assert.equal(await advisorOwnsStudent(db, 'a1', 's2'), false, 'ended link');
  assert.equal(await advisorOwnsStudent(db, 'a2', 's1'), false, 'other advisor');
});

test('role labels include the OJT Advisor', async () => {
  const { accountRoleLabel } = await import('../shared/types/roles.ts');
  assert.equal(accountRoleLabel('Advisor'), 'OJT Advisor');
});

test('middleware lets only an Advisor into /advisor', async () => {
  const { webFixture, signedIn } = require('./web-fixture.cjs');
  assert.equal((await signedIn('Advisor')('http://localhost/advisor')).headers.get('x-middleware-next'), '1');
  assert.match((await signedIn('Coordinator')('http://localhost/advisor/messages')).headers.get('location'), /reason=unauthorized/);
  assert.match((await webFixture()('http://localhost/advisor')).headers.get('location'), /\/auth\/sign-in$/);
});

test('the advisor layout and the migration agree on the role', () => {
  assert.match(read('apps/web/app/(dashboard)/advisor/layout.tsx'), /user\.role !== 'Advisor'/);
  assert.match(read('supabase/migrations/20261205000200_advisor_role.sql'), /'Student', 'Coordinator', 'Supervisor', 'Admin', 'Advisor'/);
});
