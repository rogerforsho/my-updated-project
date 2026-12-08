// Every tab of the staff portal shows a loading skeleton shaped like the page it stands in for (not the dashboard home one).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'apps', 'web', 'app', '(dashboard)');
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
// dashboard uses the dashboard-home skeleton on purpose; map and program-head only redirect.
const EXEMPT = new Set(['dashboard', 'map', 'program-head', 'program-head/reports']);

test('every tab page has its own loading file that picks a shared shape', () => {
  const pages = walk(root).filter(f => path.basename(f) === 'page.tsx').map(f => path.relative(root, path.dirname(f)).split(path.sep).join('/')).filter(d => d && !EXEMPT.has(d));
  assert.ok(pages.length >= 36, `found ${pages.length} tabs`);
  for (const dir of pages) {
    const file = path.join(root, dir, 'loading.tsx');
    assert.ok(fs.existsSync(file), `${dir} has no loading.tsx`);
    assert.match(fs.readFileSync(file, 'utf8'), /from '@\/src\/components\/ui\/PageLoading'/, `${dir} does not use a shared shape`);
  }
});

test('Settings, Admin and Advisor no longer inherit the dashboard-home skeleton', () => {
  const shape = dir => fs.readFileSync(path.join(root, dir, 'loading.tsx'), 'utf8').match(/<(\w+Loading) \/>/)[1];
  assert.equal(shape('settings'), 'FormLoading');
  assert.equal(shape('admin'), 'StatsTableLoading');
  assert.equal(shape('advisor'), 'StatsTableLoading');
  assert.equal(shape('advisor/messages'), 'ChatLoading');
  assert.equal(shape('coordinator/chat'), 'ChatLoading');
  assert.equal(shape('coordinator/map'), 'MapLoading');
  assert.equal(shape('coordinator/non-working-days'), 'CalendarLoading');
});

test('every shape announces that it is loading and stays within the page width', () => {
  const shapes = fs.readFileSync(path.join(__dirname, '..', 'apps', 'web', 'src', 'components', 'ui', 'PageLoading.tsx'), 'utf8');
  assert.ok(shapes.includes('aria-busy="true"') && shapes.includes('max-w-7xl'));
  for (const name of ['TableLoading', 'CardGridLoading', 'ChatLoading', 'FormLoading', 'StatsTableLoading', 'MapLoading', 'CalendarLoading'])
    assert.ok(shapes.includes(`export function ${name}`), name);
  assert.ok(!/grid-cols-\$\{/.test(shapes), 'Tailwind cannot see a class built from a variable');
});
