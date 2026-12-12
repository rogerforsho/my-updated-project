// Source-level check: Supervisor and Student landing guides carry Taglish copy and the section uses it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'apps', 'web', 'src', 'components', 'landing');
const data = fs.readFileSync(path.join(dir, 'roleGuides.ts'), 'utf8');
const section = fs.readFileSync(path.join(dir, 'RoleGuideSection.tsx'), 'utf8');

test('supervisor and student guides have Taglish steps', () => {
  for (const key of ['supervisor', 'student']) {
    const entry = data.split(/\n  \{ key: /).find((e) => e.startsWith(`'${key}'`));
    assert.ok(entry, `${key} guide exists`);
    const tl = entry.split('tl: {')[1];
    assert.ok(tl, `${key} has tl`);
    assert.match(tl, /how: \['[^']+/);
    assert.match(tl, /day: \['[^']+/);
  }
});

test('landing section switches to the Taglish copy', () => {
  assert.match(section, /base\.tl/);
  assert.match(section, /Taglish/);
});
