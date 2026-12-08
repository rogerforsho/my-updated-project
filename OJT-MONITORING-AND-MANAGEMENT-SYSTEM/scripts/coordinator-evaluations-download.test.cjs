const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..', 'apps', 'web');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

test('evaluations ZIP route is Coordinator-only, same-origin, rate-limited and uses the user session', () => {
  const src = read('app/api/coordinator/evaluations/pack/route.ts');
  assert.match(src, /profile\.role !== 'Coordinator'/);
  assert.match(src, /new URL\(origin\)\.host !== request\.headers\.get\('host'\)/);
  assert.match(src, /authActionLimit\(/);
  assert.match(src, /supabase\.from\('evaluations'\)/);
  assert.doesNotMatch(src, /getServiceClient/, 'rows must be read through RLS');
  assert.match(src, /MAX_FORMS/);
});

test('supervisor evaluations page offers CSV, ZIP and a PDF button on every card', () => {
  const src = read('app/(dashboard)/coordinator/supervisor-evaluations/page.tsx');
  assert.match(src, /Spreadsheet \(\.csv\)/);
  assert.match(src, /\/api\/coordinator\/evaluations\/pack/);
  assert.match(src, /No form data/);
});
