const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ADVISOR = ['/advisor', '/advisor/messages'];

test('only the most specific menu item is active (Messages must not light up My Advisees)', async () => {
  const { activeHref } = await import('../apps/web/src/lib/nav-active.ts');
  assert.strictEqual(activeHref('/advisor/messages', ADVISOR), '/advisor/messages');
  assert.strictEqual(activeHref('/advisor', ADVISOR), '/advisor');
});

test('a nested page keeps its parent item active, and /dashboard matches only itself', async () => {
  const { activeHref } = await import('../apps/web/src/lib/nav-active.ts');
  assert.strictEqual(activeHref('/coordinator/students/123', ['/coordinator/approvals', '/coordinator/students']), '/coordinator/students');
  assert.strictEqual(activeHref('/dashboard/anything', ['/dashboard']), null);
  assert.strictEqual(activeHref('/dashboard', ['/dashboard']), '/dashboard');
  // A sibling that merely shares a prefix is not a parent.
  assert.strictEqual(activeHref('/coordinator/students-archive', ['/coordinator/students']), null);
});

test('the sidebar uses activeHref instead of a bare startsWith', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'src', 'components', 'layout', 'Sidebar.tsx'), 'utf8');
  assert.match(src, /activeHref\(/);
  assert.doesNotMatch(src, /pathname\.startsWith\(item\.href\)/);
});
