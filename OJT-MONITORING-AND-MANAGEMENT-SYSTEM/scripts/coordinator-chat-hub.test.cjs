const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
const { sidebarRoutes, routeFor } = require('./ts-load.cjs').loadTs('apps/web/src/lib/role-routes.ts');
const sidebarLabels = (role) => sidebarRoutes(role).map(r => r.label);

test('Coordinator sidebar has one Chat entry and no Messages or Group Chat tab', () => {
  const items = sidebarRoutes('Coordinator');
  assert.ok(items.some(r => r.label === 'Chat' && r.href === '/coordinator/chat'));
  assert.ok(!items.some(r => r.label === 'Messages' || r.label === 'Group Chat'));
});

test('old chat URLs redirect and keep the conversation query', () => {
  assert.match(read('app/(dashboard)/coordinator/messages/page.tsx'), /redirect\(.*\/coordinator\/chat\?conversation=/s);
  assert.match(read('app/(dashboard)/coordinator/group-chat/page.tsx'), /redirect\('\/coordinator\/chat\?view=group'\)/);
  assert.ok(routeFor('/coordinator/chat'));
});

test('chat components follow the department theme', () => {
  for (const f of ['src/components/chat/ChatWorkspace.tsx', 'src/components/chat/GroupChatWorkspace.tsx', 'src/components/chat/CoordinatorChatHub.tsx']) {
    assert.doesNotMatch(read(f), /teal-|emerald-|#0A3824/, f);
  }
  assert.doesNotMatch(read('src/components/chat/ChatWorkspace.tsx'), /type="file"/, 'use FilePicker');
});

test('Notifications live in the bell: no sidebar tab, old pages redirect, bell opens a dropdown', () => {
  for (const role of ['Coordinator', 'Supervisor', 'Advisor', 'Admin']) assert.ok(!sidebarLabels(role).includes('Notifications'), role);
  for (const r of ['coordinator', 'supervisor']) assert.match(read(`app/(dashboard)/${r}/notifications/page.tsx`), /redirect\('\/dashboard'\)/);
  const bell = read('src/components/notifications/StaffNotificationBell.tsx');
  assert.match(bell, /role="dialog"/);
  assert.match(bell, /Mark all read/);
  assert.match(bell, /\/coordinator\/chat/);
});
