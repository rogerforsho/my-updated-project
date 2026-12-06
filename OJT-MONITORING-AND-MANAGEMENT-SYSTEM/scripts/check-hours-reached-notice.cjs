// Isolated PostgreSQL check: the student gets exactly one in-app notice when Credited Hours first reach the Required Hours.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261206000100_notify_student_hours_reached.sql'), 'utf8');
  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE TABLE public.students(student_id uuid PRIMARY KEY, user_id uuid, course text, required_hours int);
    CREATE TABLE public.attendance(attendance_id serial PRIMARY KEY, student_id uuid, verification_status text, time_in timestamptz, time_out timestamptz, credited_hours numeric);
    CREATE TABLE public.internship_progress(student_id uuid PRIMARY KEY, completed_hours numeric, remaining_hours numeric, progress_status text, updated_at timestamptz);
    CREATE TABLE public.notifications(notification_id serial PRIMARY KEY, receiver_user_id uuid NOT NULL, message text NOT NULL, status text NOT NULL, notification_date timestamptz);
    CREATE FUNCTION public.required_hours_for_course(c text) RETURNS integer LANGUAGE sql AS $$ SELECT 486 $$;
    INSERT INTO public.students VALUES ('${id(1)}', '${id(101)}', 'BSIT', 16);
    SET check_function_bodies = off;
  `);
  await db.exec(migration);
  await db.exec(migration); // reapplying must be safe
  await db.exec(`CREATE TRIGGER recompute AFTER INSERT OR UPDATE ON public.attendance FOR EACH ROW EXECUTE FUNCTION public.recompute_internship_progress()`);

  const notices = async () => (await db.query(`SELECT message FROM public.notifications WHERE receiver_user_id = '${id(101)}'`)).rows;
  const day = n => `INSERT INTO public.attendance(student_id, verification_status, time_in, time_out, credited_hours) VALUES ('${id(1)}', 'verified', now(), now(), 8)`;

  await db.exec(day(1));
  assert.equal((await notices()).length, 0, '8 of 16 hours: no notice yet');
  await db.exec(day(2));
  const reached = await notices();
  assert.equal(reached.length, 1, 'crossing the target sends one notice');
  assert.match(reached[0].message, /reached your required OJT hours/);
  await db.exec(day(3));
  assert.equal((await notices()).length, 1, 'further hours do not repeat the notice');
  await db.exec(`UPDATE public.attendance SET credited_hours = 9 WHERE attendance_id = 1`);
  assert.equal((await notices()).length, 1, 'recomputing while already complete does not repeat it');
  console.log('hours-reached notice check passed');
}

main().catch(error => { console.error(error); process.exit(1); });
