// Moving between tabs of the staff portal: the scrolling <main> lives in the shared layout, so it survives every navigation.
// Without a reset the next tab opens scrolled to wherever the last one was, and the fade-in only ever plays once.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const shell = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'src', 'components', 'layout', 'DashboardShell.tsx'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'app', 'globals.css'), 'utf8');

test('a new tab opens at the top of the page, not where the previous tab was scrolled', () => {
  assert.ok(shell.includes('usePathname()'), 'the shell knows the current route');
  assert.ok(/mainRef\.current\??\.scrollTo\(\{ top: 0 \}\)|mainRef\.current\.scrollTop = 0/.test(shell), 'the scrolling main is reset on navigation');
});

test('every tab change plays a short fade on the new page, opacity only so fixed children are not trapped', () => {
  assert.ok(shell.includes('key={pathname}'), 'the content is re-keyed by route so the animation replays');
  const block = css.match(/@keyframes pageEnter\s*\{[^}]*\{[^}]*\}[^}]*\{[^}]*\}\s*\}/);
  assert.ok(block, 'a pageEnter animation exists');
  assert.ok(!/transform/.test(block[0]), 'no transform: a transformed ancestor would pin position:fixed dialogs to the page');
  assert.ok(/\.page-enter\s*\{[^}]*animation:\s*pageEnter/.test(css));
  assert.ok(!/<main[^>]*page-fade-in/.test(shell), 'the layout main no longer carries the one-time fade');
});
