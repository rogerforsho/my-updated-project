// Advisors receive notifications (new advisee message), so the navbar must give them the working bell.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web', 'src', 'components');
const navbar = fs.readFileSync(path.join(web, 'layout', 'Navbar.tsx'), 'utf8');
const bell = fs.readFileSync(path.join(web, 'notifications', 'StaffNotificationBell.tsx'), 'utf8');

test('navbar renders the notification bell for Advisors', () => {
  const guard = navbar.match(/\{user\.role === [^?]+\?\s*\(\s*<StaffNotificationBell/);
  assert.ok(guard, 'bell conditional not found');
  assert.match(guard[0], /'Advisor'/);
});

test('the bell accepts the Advisor role and routes it to its own messages page', () => {
  assert.match(bell, /role: 'Coordinator' \| 'Supervisor' \| 'Advisor'/);
  assert.match(bell, /\/advisor\/messages/);
});
