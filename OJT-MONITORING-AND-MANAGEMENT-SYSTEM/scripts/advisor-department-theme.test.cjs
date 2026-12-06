const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

test('dashboard layout themes an Advisor by advisors.department', () => {
  const src = read('app/(dashboard)/layout.tsx');
  assert.match(src, /user\.role === 'Advisor'/);
  assert.match(src, /from\('advisors'\)\.select\('department'\)/);
});

test('advisor screens use the department theme, not fixed teal/emerald', () => {
  for (const f of [
    'app/(dashboard)/advisor/page.tsx',
    'app/(dashboard)/advisor/messages/page.tsx',
    'src/components/advisor/AdviseeDetailDrawer.tsx',
    'src/components/advisor/AdvisorChatDrawer.tsx',
  ]) {
    assert.doesNotMatch(read(f), /teal-|emerald-|#0A3824/, f);
  }
});
