// Advisor dashboard rules (ADR 0013): who is pre-deployment, deployed, or needs attention.
const test = require('node:test');
const assert = require('node:assert/strict');

const step = (id, state) => ({ id, name: `Doc ${id}`, state, unlocked: true, remarks: null, report_id: null });
const facts = over => ({
  steps: [step('a', 'approved'), step('b', 'approved'), step('c', 'approved'), step('d', 'approved')],
  assignmentStatus: 'active', assignmentStart: '2026-11-02', lastTimeIn: '2026-12-04',
  today: '2026-12-05', completedHours: 240, requiredHours: 486, ...over,
});

test('weekdaysBetween counts Mon-Fri only and excludes today', async () => {
  const { weekdaysBetween } = await import('../shared/advisorDashboard.ts');
  // 2026-12-04 is a Friday.
  assert.equal(weekdaysBetween('2026-12-05', '2026-12-07'), 0, 'Sat and Sun');
  assert.equal(weekdaysBetween('2026-12-05', '2026-12-08'), 1, 'Mon');
  assert.equal(weekdaysBetween('2026-12-07', '2026-12-10'), 3, 'Mon Tue Wed');
  assert.equal(weekdaysBetween('2026-12-07', '2026-12-07'), 0);
});

test('a deployed student who logged yesterday is fine; progress comes from verified hours', async () => {
  const { classifyAdvisee } = await import('../shared/advisorDashboard.ts');
  const s = classifyAdvisee(facts());
  assert.equal(s.phase, 'deployed');
  assert.equal(s.percent, 49);
  assert.equal(s.needsAttention, false);
});

test('a weekend gap does not flag a student, three missed working days does', async () => {
  const { classifyAdvisee } = await import('../shared/advisorDashboard.ts');
  assert.equal(classifyAdvisee(facts({ lastTimeIn: '2026-12-04', today: '2026-12-07' })).needsAttention, false, 'Fri log, checked Monday');
  assert.equal(classifyAdvisee(facts({ lastTimeIn: '2026-12-04', today: '2026-12-09' })).needsAttention, false, 'Mon, Tue missed');
  const flagged = classifyAdvisee(facts({ lastTimeIn: '2026-12-04', today: '2026-12-10' }));
  assert.equal(flagged.needsAttention, true, 'Mon, Tue, Wed missed');
  assert.match(flagged.reasons.join(), /No time-in for 3 working days/);
});

test('a deployed student who never timed in is measured from the start date; an old placement does not count', async () => {
  const { classifyAdvisee } = await import('../shared/advisorDashboard.ts');
  const never = classifyAdvisee(facts({ lastTimeIn: null, assignmentStart: '2026-12-01', today: '2026-12-04' }));
  assert.equal(never.missedWeekdays, 3, 'Tue Dec 1, Wed Dec 2, Thu Dec 3');
  assert.equal(never.needsAttention, true);
  const old = classifyAdvisee(facts({ lastTimeIn: '2026-10-01', assignmentStart: '2026-12-03', today: '2026-12-05' }));
  assert.equal(old.missedWeekdays, 2);
  assert.equal(old.needsAttention, false);
  const started = classifyAdvisee(facts({ lastTimeIn: null, assignmentStart: '2026-12-05', today: '2026-12-05' }));
  assert.equal(started.needsAttention, false, 'placed today');
});

test('a rejected document needs attention in any phase', async () => {
  const { classifyAdvisee } = await import('../shared/advisorDashboard.ts');
  const s = classifyAdvisee(facts({
    assignmentStatus: null, assignmentStart: null, lastTimeIn: null, completedHours: 0,
    steps: [step('a', 'approved'), step('b', 'rejected'), step('c', 'locked'), step('d', 'locked')],
  }));
  assert.equal(s.phase, 'pre_deployment');
  assert.equal(s.needsAttention, true);
  assert.deepEqual([...s.reasons], ['Rejected: Doc b']);
});

test('pre-deployment, deployed and completed phases', async () => {
  const { classifyAdvisee } = await import('../shared/advisorDashboard.ts');
  assert.equal(classifyAdvisee(facts({ assignmentStatus: null, completedHours: 0 })).phase, 'pre_deployment');
  assert.equal(classifyAdvisee(facts({ assignmentStatus: 'completed', completedHours: 100 })).phase, 'pre_deployment', 'ended early, awaiting a new placement');
  assert.equal(classifyAdvisee(facts({ assignmentStatus: 'completed', completedHours: 486 })).phase, 'completed');
  assert.equal(classifyAdvisee(facts({ completedHours: 486 })).percent, 100);
  assert.equal(classifyAdvisee(facts({ requiredHours: 0 })).percent, 0, 'no divide by zero');
  // Not deployed: inactivity is never measured.
  assert.equal(classifyAdvisee(facts({ assignmentStatus: null, lastTimeIn: null, today: '2026-12-30' })).needsAttention, false);
});

test('templates are ready-made and short enough to send as a message', async () => {
  const { ADVISOR_MESSAGE_TEMPLATES } = await import('../shared/advisorDashboard.ts');
  assert.ok(ADVISOR_MESSAGE_TEMPLATES.length >= 3);
  for (const t of ADVISOR_MESSAGE_TEMPLATES) assert.ok(t.text.length > 10 && t.text.length <= 4000);
});
