// The sidebar badge must count what its page lists: assigned students only, weekly-journal types only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', p), 'utf8');

test('supervisor pending counts use the same scope as the pages they link to', () => {
  const src = read('src/services/supervisorPending.ts');
  assert.match(src, /SUPERVISOR_REVIEW_REPORT_TYPES/);
  assert.match(src, /supervisor_id/);
  assert.match(src, /\.in\('student_id', studentIds\)/);
});
