// Isolated PostgreSQL check (ADR 0012): a student can have only one requirement document waiting for
// review per type, so a double tap cannot create two `submitted` rows. Resubmitting after a rejection,
// other students and non-requirement report types are unaffected. Re-running the migration is safe.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const file = path.join(__dirname, '..', 'supabase/migrations/20261205000800_one_pending_requirement_per_type.sql');
  assert.ok(fs.existsSync(file), 'migration 20261205000800_one_pending_requirement_per_type.sql is missing');
  const migration = fs.readFileSync(file, 'utf8');
  const db = new PGlite();
  const s1 = '00000000-0000-4000-8000-000000000011', s2 = '00000000-0000-4000-8000-000000000012';
  await db.exec(`CREATE TABLE public.reports(report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL, report_type text NOT NULL, status text NOT NULL);`);
  const add = (student, type, status) => db.query('INSERT INTO public.reports(student_id, report_type, status) VALUES ($1,$2,$3)', [student, type, status]);
  await add(s1, 'OJT Resume', 'rejected'); // history from before the index
  await db.exec(migration);
  await db.exec(migration);

  const types = ['OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver'];
  for (const type of types) {
    await add(s1, type, 'submitted');
    await assert.rejects(add(s1, type, 'submitted'), e => e.code === '23505', `${type}: a second submitted row must be refused`);
    await add(s2, type, 'submitted'); // another student is unaffected
  }
  await db.query(`UPDATE public.reports SET status='rejected' WHERE student_id=$1 AND report_type='OJT Resume'`, [s1]);
  await add(s1, 'OJT Resume', 'submitted'); // resubmit after a rejection
  await db.query(`UPDATE public.reports SET status='approved' WHERE student_id=$1 AND report_type='OJT Resume' AND status='submitted'`, [s1]);
  await add(s1, 'Weekly Journal', 'submitted');
  await add(s1, 'Weekly Journal', 'submitted'); // other report types may repeat
  console.log('PASS: one requirement document per type can wait for review; resubmission, other students and other report types are unaffected.');
}
main().catch(e => { console.error(e); process.exit(1); });
