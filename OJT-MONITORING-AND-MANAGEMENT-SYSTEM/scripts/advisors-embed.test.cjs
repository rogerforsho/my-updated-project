const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

// advisors has two foreign keys to users (user_id, created_by) and users relates back through user_id.
// PostgREST then answers PGRST201 unless the embed names the constraint; a column hint is not enough.
test('advisors embed of users names the foreign-key constraint', () => {
  const src = fs.readFileSync(__dirname + '/../apps/web/src/services/advisors.ts', 'utf8');
  assert.match(src, /users!advisors_user_id_fkey!inner\(/);
  assert.doesNotMatch(src, /users!(user_id!)?inner\(/);
});
