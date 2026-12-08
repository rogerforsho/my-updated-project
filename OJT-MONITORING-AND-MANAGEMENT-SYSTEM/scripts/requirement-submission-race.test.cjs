const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// The database index is the lock; the routes must turn its refusal into a clean 409, not a 503.
for (const route of ['apps/web/app/api/mobile/reports/route.ts', 'apps/web/app/api/mobile/requirements/resume/route.ts']) {
  test(`${route} maps a duplicate pending submission (23505) to 409`, () => {
    const src = read(route);
    assert.match(src, /error\?\.code === '23505'/);
    assert.match(src, /status: 409/);
  });
}
