// Isolated PostgreSQL check for ADR 0017: 12-month selfie/GPS purge, and Advisors reading attendance without coordinates.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const read = f => fs.readFileSync(path.join(__dirname, '../supabase/migrations', f), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

async function main() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA private;
    CREATE FUNCTION private.advisor_has_student(s uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT s = '${id(1)}'::uuid $$;
    CREATE TABLE public.students (student_id uuid PRIMARY KEY);
    CREATE TABLE public.attendance (
      attendance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, attendance_date date,
      time_in timestamptz, time_out timestamptz, verification_status text, credited_hours numeric(6,2),
      time_in_selfie_path text NOT NULL, time_out_selfie_path text,
      time_in_lat numeric, time_in_lng numeric, time_out_lat numeric, time_out_lng numeric
    );
    CREATE POLICY advisor_read_advisee_attendance ON public.attendance FOR SELECT TO authenticated USING (true);
  `);
  await db.exec(read('20261212000200_privacy_consent_and_advisor_attendance_view.sql'));
  await db.exec(read('20261212000300_attendance_media_retention.sql'));

  // Student 1 finished 2 years ago (expired); student 2 attended last month; student 3 has an old and a recent row.
  await db.exec(`
    INSERT INTO public.students VALUES ('${id(1)}'), ('${id(2)}'), ('${id(3)}');
    INSERT INTO public.attendance (student_id, attendance_date, time_in, verification_status, credited_hours, time_in_selfie_path, time_in_lat, time_in_lng) VALUES
      ('${id(1)}', current_date - 730, now() - interval '730 days', 'verified', 8, '${id(1)}/old.jpg', 14.7, 121.1),
      ('${id(2)}', current_date - 30,  now() - interval '30 days',  'verified', 8, '${id(2)}/new.jpg', 14.7, 121.1),
      ('${id(3)}', current_date - 800, now() - interval '800 days', 'verified', 8, '${id(3)}/older.jpg', 14.7, 121.1),
      ('${id(3)}', current_date - 10,  now() - interval '10 days',  'verified', 8, '${id(3)}/recent.jpg', 14.7, 121.1);
  `);

  const expired = (await db.query('SELECT * FROM public.list_expired_attendance_media(12, 100)')).rows;
  const paths = expired.map(r => r.time_in_selfie_path).sort();
  assert.deepEqual(paths, [`${id(1)}/old.jpg`], 'only a student whose last attendance is over 12 months old is expired');

  const n = (await db.query('SELECT public.scrub_attendance_media($1::uuid[]) AS n', [expired.map(r => r.attendance_id)])).rows[0].n;
  assert.equal(n, 1);
  const rows = (await db.query('SELECT student_id, time_in_selfie_path, time_in_lat, credited_hours FROM public.attendance ORDER BY attendance_date')).rows;
  const old = rows.find(r => r.student_id === id(1));
  assert.equal(old.time_in_selfie_path, null); assert.equal(old.time_in_lat, null);
  assert.equal(Number(old.credited_hours), 8, 'credited hours survive the purge');
  assert.equal(rows.filter(r => r.time_in_selfie_path).length, 3, 'recent and still-active students keep their media');
  assert.equal((await db.query('SELECT * FROM public.list_expired_attendance_media(12, 100)')).rows.length, 0, 'second run finds nothing');

  // Advisors: the broad row policy is gone; the function returns hours/times only and enforces the advisee check.
  const policies = (await db.query("SELECT 1 FROM pg_policies WHERE policyname = 'advisor_read_advisee_attendance'")).rows;
  assert.equal(policies.length, 0);
  const advisee = (await db.query(`SELECT * FROM public.advisor_advisee_attendance('${id(1)}')`)).rows;
  assert.equal(advisee.length, 1);
  assert.deepEqual(Object.keys(advisee[0]).sort(), ['attendance_date', 'credited_hours', 'time_in', 'time_out', 'verification_status']);
  assert.equal((await db.query(`SELECT * FROM public.advisor_advisee_attendance('${id(2)}')`)).rows.length, 0, 'not the advisor\'s student');

  // Only the service role may run the purge functions.
  const grants = (await db.query(`SELECT has_function_privilege('authenticated','public.scrub_attendance_media(uuid[])','EXECUTE') a,
    has_function_privilege('service_role','public.scrub_attendance_media(uuid[])','EXECUTE') s`)).rows[0];
  assert.deepEqual([grants.a, grants.s], [false, true]);
  console.log('check-attendance-media-retention: ok');
}
main().catch(e => { console.error(e); process.exit(1); });
