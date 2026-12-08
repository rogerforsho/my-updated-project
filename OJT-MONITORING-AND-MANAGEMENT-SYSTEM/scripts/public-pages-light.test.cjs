const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

// Source-level: the pattern lives in a TS file, so read it from text.
const src = fs.readFileSync('apps/web/src/components/theme/theme-paths.ts', 'utf8');
const re = new RegExp(src.match(/= \/(.+)\/;/)[1]);

test('public pages are always light, portal pages may be dark', () => {
  for (const p of ['/', '/auth/sign-in', '/auth/set-password', '/verify-certificate', '/downloads/app']) assert.equal(re.test(p), false, p);
  for (const p of ['/admin', '/coordinator/chat', '/supervisor/students', '/advisor/messages', '/settings']) assert.equal(re.test(p), true, p);
});

test('layout script and ThemeProvider both use the same path rule', () => {
  assert.match(fs.readFileSync('apps/web/app/layout.tsx', 'utf8'), /DARK_ALLOWED_PATH/);
  assert.match(fs.readFileSync('apps/web/src/components/theme/ThemeProvider.tsx', 'utf8'), /DARK_ALLOWED_PATH/);
});
