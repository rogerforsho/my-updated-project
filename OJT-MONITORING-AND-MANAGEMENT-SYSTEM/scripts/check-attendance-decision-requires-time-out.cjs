// Isolated PostgreSQL check: an open shift (no time-out) cannot be verified or rejected; a closed one can.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;
    CREATE TABLE public.attendance (
      attendance_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), time_in timestamptz, time_out timestamptz,
      verification_status text NOT NULL DEFAULT 'pending'
    );
  `);
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261215000100_attendance_decision_requires_time_out.sql'), 'utf8'));
  const open = (await db.query(`INSERT INTO public.attendance (time_in) VALUES (now()) RETURNING attendance_id`)).rows[0].attendance_id;
  const set = (status) => db.query(`UPDATE public.attendance SET verification_status = $1 WHERE attendance_id = $2`, [status, open]);

  await assert.rejects(set('verified'), /before the student times out/);
  await assert.rejects(set('rejected'), /before the student times out/);
  await set('pending'); // unchanged status is allowed

  await db.query(`UPDATE public.attendance SET time_out = now() WHERE attendance_id = $1`, [open]);
  await set('verified');
  assert.equal((await db.query(`SELECT verification_status FROM public.attendance WHERE attendance_id = $1`, [open])).rows[0].verification_status, 'verified');
  console.log('attendance decision requires time-out: ok');
}
main().catch(e => { console.error(e); process.exit(1); });
