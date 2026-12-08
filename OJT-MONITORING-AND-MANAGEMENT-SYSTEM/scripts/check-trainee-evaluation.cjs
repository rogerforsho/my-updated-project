// Isolated PostgreSQL check: the Practicum Trainee form adds two nullable Part I columns to evaluations
// without disturbing rows saved with the older five-dimension rubric.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261205000300_trainee_evaluation_form.sql'), 'utf8');
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.evaluations(
      evaluation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL,
      performance_score numeric, rubric_scores jsonb, feedback text NOT NULL DEFAULT '');
    INSERT INTO public.evaluations(student_id, performance_score, rubric_scores)
      VALUES (gen_random_uuid(), 82, '{"technical_competence":25,"productivity_dependability":16}');
  `);
  await db.exec(migration);
  await db.exec(migration); // re-running must be safe

  const legacy = (await db.query('SELECT division_assigned, field_of_training, performance_score FROM public.evaluations')).rows[0];
  assert.equal(legacy.division_assigned, null, 'legacy row keeps null Part I fields');
  assert.equal(Number(legacy.performance_score), 82, 'legacy score is untouched');

  const insert = (division, field) => db.query(
    'INSERT INTO public.evaluations(student_id, performance_score, division_assigned, field_of_training) VALUES (gen_random_uuid(), 90, $1, $2)', [division, field]);
  await insert('IT Department', 'Web development');
  await insert(null, null);
  await assert.rejects(() => insert('   ', 'Web development'), /check constraint/, 'blank division is rejected');
  await assert.rejects(() => insert('IT', 'x'.repeat(121)), /check constraint/, 'field is capped at 120 characters');

  await db.close();
  console.log('PASS: trainee evaluation Part I columns are additive and validated; legacy evaluations are untouched.');
}

main().catch(error => { console.error(error); process.exit(1); });
