const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('student advisor chat route authenticates, rate-limits and never trusts a student id from the request', () => {
  const route = read('apps/web/app/api/mobile/advisor-chat/route.ts');
  assert.match(route, /mobileBffPreamble/);
  assert.match(route, /action: 'advisor_message'/);
  assert.match(route, /eq\('user_id', actor\.user\.id\)/);
  assert.doesNotMatch(route, /body\.student_id/);
  assert.match(route, /p_kind: 'message'/, 'a student can only send plain messages, never broadcasts');
});

test('advisor and group chat outboxes never flush each other\'s messages', () => {
  const outbox = read('apps/mobile/src/lib/chatOutbox.ts');
  assert.match(outbox, /i\.channel === channel/);
  assert.match(read('apps/mobile/src/services/advisorChat.ts'), /listChatOutbox\(userId, 'advisor'\)/);
  assert.match(read('apps/mobile/src/services/groupChat.ts'), /listChatOutbox\(userId\)\)/);
});

test('the advisor chat is reachable from the student Chat tab', () => {
  assert.match(read('apps/mobile/src/screens/chat/ChatScreen.tsx'), /<AdvisorChatScreen \/>/);
  assert.match(read('apps/mobile/src/navigation/StudentNavigator.tsx'), /name: 'Chat', component: ChatScreen/);
});
