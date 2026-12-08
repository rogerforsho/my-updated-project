const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const file = path.resolve(__dirname, '..', 'shared', 'journalReminder.ts');
const exports_ = {};
new Function('exports', ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(exports_);
const { planWeeklyJournalReminder } = exports_;

// 2026-11-23 is a Monday. Friday 15:00 Manila = 07:00 UTC the same day.
const FRIDAY = '2026-11-27T07:00:00.000Z';
const NEXT_FRIDAY = '2026-12-04T07:00:00.000Z';
const plan = (now, submittedDates = []) => planWeeklyJournalReminder({ now: new Date(now), submittedDates });

test('Monday morning with nothing submitted: this Friday 3 PM Manila', () => {
  assert.equal(plan('2026-11-22T22:00:00Z').at.toISOString(), FRIDAY);
});

test('Friday after 3 PM: next Friday', () => {
  assert.equal(plan('2026-11-27T08:00:00Z').at.toISOString(), NEXT_FRIDAY);
});

test('submitted this week: skipped to next Friday', () => {
  assert.equal(plan('2026-11-24T02:00:00Z', ['2026-11-24T01:00:00Z']).at.toISOString(), NEXT_FRIDAY);
});

test('a journal from last week does not count for this week', () => {
  assert.equal(plan('2026-11-24T02:00:00Z', ['2026-11-20T01:00:00Z']).at.toISOString(), FRIDAY);
});

test('Sunday night Manila belongs to the old week; Monday 00:00 Manila starts the new one', () => {
  // Sunday 2026-11-22 23:30 Manila = 15:30 UTC. Submitting then counts for the week ending that day.
  assert.equal(plan('2026-11-22T15:45:00Z', ['2026-11-22T15:30:00Z']).at.toISOString(), FRIDAY);
  // Monday 2026-11-23 00:30 Manila = Sunday 16:30 UTC is already the new week.
  assert.equal(plan('2026-11-22T16:45:00Z', ['2026-11-22T15:30:00Z']).at.toISOString(), FRIDAY);
});

test('copy tells the student what to do', () => {
  const r = plan('2026-11-22T22:00:00Z');
  assert.equal(r.title, 'Weekly Journal due');
  assert.match(r.body, /Submit this week's Weekly Journal/);
});
