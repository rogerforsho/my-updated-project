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
    'src/components/advisor/AdvisorThread.tsx',
    'src/components/advisor/AdvisorInbox.tsx',
  ]) {
    assert.doesNotMatch(read(f), /teal-|emerald-|#0A3824/, f);
  }
});

test('coordinator brand surfaces use the department theme, not fixed teal/hex green', () => {
  for (const f of [
    'src/components/coordinator/TargetHoursPanel.tsx',
    'src/components/SupervisorInvitesPanel.tsx',
    'src/components/chat/ChatWorkspace.tsx',
    'src/components/chat/GroupChatWorkspace.tsx',
    'app/(dashboard)/coordinator/approvals/page.tsx',
    'app/(dashboard)/coordinator/evaluations/page.tsx',
    'app/(dashboard)/coordinator/supervisor-evaluations/page.tsx',
  ]) {
    assert.doesNotMatch(read(f), /teal-|#0A3824|#092E1D/, f);
  }
});
