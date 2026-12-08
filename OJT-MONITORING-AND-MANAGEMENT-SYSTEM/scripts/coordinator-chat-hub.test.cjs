const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

test('Coordinator sidebar has one Chat entry and no Messages or Group Chat tab', () => {
  const nav = read('src/components/layout/Sidebar.tsx');
  const coordinator = nav.slice(nav.indexOf('Coordinator: ['), nav.indexOf('Supervisor: ['));
  assert.match(coordinator, /label: 'Chat', href: '\/coordinator\/chat'/);
  assert.doesNotMatch(coordinator, /label: 'Messages'|label: 'Group Chat'/);
});

test('old chat URLs redirect and keep the conversation query', () => {
  assert.match(read('app/(dashboard)/coordinator/messages/page.tsx'), /redirect\(.*\/coordinator\/chat\?conversation=/s);
  assert.match(read('app/(dashboard)/coordinator/group-chat/page.tsx'), /redirect\('\/coordinator\/chat\?view=group'\)/);
  assert.match(read('middleware.ts'), /'\/coordinator\/chat'/);
});

test('chat components follow the department theme', () => {
  for (const f of ['src/components/chat/ChatWorkspace.tsx', 'src/components/chat/GroupChatWorkspace.tsx', 'src/components/chat/CoordinatorChatHub.tsx']) {
    assert.doesNotMatch(read(f), /teal-|emerald-|#0A3824/, f);
  }
  assert.doesNotMatch(read('src/components/chat/ChatWorkspace.tsx'), /type="file"/, 'use FilePicker');
});

test('Notifications live in the bell: no sidebar tab, old pages redirect, bell opens a dropdown', () => {
  const nav = read('src/components/layout/Sidebar.tsx');
  assert.doesNotMatch(nav, /label: 'Notifications'/);
  for (const r of ['coordinator', 'supervisor']) assert.match(read(`app/(dashboard)/${r}/notifications/page.tsx`), /redirect\('\/dashboard'\)/);
  const bell = read('src/components/notifications/StaffNotificationBell.tsx');
  assert.match(bell, /role="dialog"/);
  assert.match(bell, /Mark all read/);
  assert.match(bell, /\/coordinator\/chat/);
});
