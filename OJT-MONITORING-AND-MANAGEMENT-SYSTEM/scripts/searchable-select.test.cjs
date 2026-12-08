// SearchableSelect filtering rules (Deploy Trainee picker and other searchable dropdowns).
const test = require('node:test');
const assert = require('node:assert/strict');

const opt = (value, label, sublabel, extra = {}) => ({ value, label, sublabel, ...extra });
const opts = [
  opt('1', 'Demo Student Bravo', '23-91002 • BSIT'),
  opt('2', 'Paolo R. Mendoza', '23-93001 • BSIT', { disabled: true }),
  opt('3', 'Mark Anthony L. Cruz', '23-90004 • BSBA'),
];

test('search matches name, student ID and program, every word', async () => {
  const { filterOptions } = await import('../apps/web/src/components/ui/searchable-select-logic.ts');
  assert.deepEqual(filterOptions(opts, 'bravo').map(o => o.value), ['1']);
  assert.deepEqual(filterOptions(opts, '93001').map(o => o.value), ['2']);
  assert.deepEqual(filterOptions(opts, 'bsit').map(o => o.value), ['1', '2']);
  assert.deepEqual(filterOptions(opts, 'mark bsba').map(o => o.value), ['3']);
  assert.deepEqual(filterOptions(opts, '  ').length, 3, 'blank query keeps all');
});

test('tabs filter and counts ignore the search text', async () => {
  const { filterOptions, tabCounts } = await import('../apps/web/src/components/ui/searchable-select-logic.ts');
  const tabs = [{ id: 'ready', label: 'Ready', match: o => !o.disabled }, { id: 'all', label: 'All', match: () => true }];
  assert.deepEqual(tabCounts(opts, tabs), { ready: 2, all: 3 });
  assert.deepEqual(filterOptions(opts, 'bsit', tabs[0]).map(o => o.value), ['1']);
});

test('arrow keys skip disabled rows and wrap', async () => {
  const { nextEnabled } = await import('../apps/web/src/components/ui/searchable-select-logic.ts');
  assert.equal(nextEnabled(opts, 0, 1), 2);
  assert.equal(nextEnabled(opts, 2, 1), 0);
  assert.equal(nextEnabled(opts, 0, -1), 2);
  assert.equal(nextEnabled(opts, -1, -1), 2);
  assert.equal(nextEnabled([], -1, 1), -1);
  assert.equal(nextEnabled([opt('x', 'X', '', { disabled: true })], 0, 1), -1);
});
