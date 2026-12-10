// The Add verified branch form picks its location on the map: no typed coordinates, and no save without a pin.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'apps/web/app/(dashboard)/coordinator/branches/page.tsx'), 'utf8');

test('branch form uses the map picker, not latitude/longitude inputs', () => {
  assert.match(src, /<LocationPickerMap/);
  assert.doesNotMatch(src, /placeholder="Latitude"|placeholder="Longitude"/);
});

test('branch cannot be saved without a pinned location', () => {
  assert.match(src, /form\.latitude === null \|\| form\.longitude === null\) \{ setError/);
  assert.match(src, /disabled=\{saving \|\| form\.latitude === null/);
});
