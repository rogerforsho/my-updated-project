const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

test('the Messages page and the chat drawer share one thread implementation', () => {
  assert.match(read('app/(dashboard)/advisor/messages/page.tsx'), /components\/advisor\/AdvisorThread/);
  assert.match(read('src/components/advisor/AdvisorChatDrawer.tsx'), /components\/advisor\/AdvisorThread/);
  // The send path (retry-safe client id) lives only in the shared hook.
  assert.match(read('src/components/advisor/AdvisorThread.tsx'), /crypto\.randomUUID\(\)/);
  assert.doesNotMatch(read('src/components/advisor/AdvisorChatDrawer.tsx'), /sendAdvisorMessage/);
});

test('the Messages page reuses the portal StatCard and the department accent', () => {
  const page = read('app/(dashboard)/advisor/messages/page.tsx');
  assert.match(page, /components\/ui\/StatCard/);
  assert.match(read('src/components/advisor/AdvisorInbox.tsx'), /var\(--cdm-green\)/);
});

test('the prototype is gone from main', () => {
  assert.ok(!fs.existsSync(path.join(web, 'src/components/advisor/MessagesPrototype.tsx')));
  assert.doesNotMatch(read('app/(dashboard)/advisor/messages/page.tsx'), /Prototype|variant/i);
});

test('the Advisor menu groups its items under Advisees', () => {
  const { sidebarRoutes } = require('./ts-load.cjs').loadTs('apps/web/src/lib/role-routes.ts');
  assert.deepEqual(sidebarRoutes('Advisor').map(r => [r.href, r.section]), [['/advisor', 'Advisees'], ['/advisor/messages', 'Advisees']]);
});
