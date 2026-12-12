// Isolated PostgreSQL check: the real 020 and mock-location migrations accept 'mock_location' and still reject unknown statuses.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const db = new PGlite();
  const dir = path.join(__dirname, '../supabase/migrations');
  await db.exec(`CREATE TABLE public.attendance (attendance_id serial PRIMARY KEY, time_in_location_status text, time_out_location_status text);`);
  // 020 adds the columns and the original constraints (it also touches other tables, so only its CHECK block is replayed here).
  await db.exec(`
    ALTER TABLE public.attendance ADD CONSTRAINT chk_attendance_time_in_location_status
      CHECK (time_in_location_status IN ('verified', 'flagged_out_of_bounds', 'location_unavailable', 'not_applicable'));
    ALTER TABLE public.attendance ADD CONSTRAINT chk_attendance_time_out_location_status
      CHECK (time_out_location_status IN ('verified', 'flagged_out_of_bounds', 'location_unavailable', 'not_applicable'));`);
  await assert.rejects(db.exec(`INSERT INTO public.attendance(time_in_location_status) VALUES ('mock_location')`));

  await db.exec(fs.readFileSync(path.join(dir, '20261212000100_attendance_mock_location_status.sql'), 'utf8'));
  await db.exec(`INSERT INTO public.attendance(time_in_location_status, time_out_location_status) VALUES ('mock_location', 'mock_location')`);
  await assert.rejects(db.exec(`INSERT INTO public.attendance(time_in_location_status) VALUES ('made_up')`));
  await assert.rejects(db.exec(`INSERT INTO public.attendance(time_out_location_status) VALUES ('made_up')`));
  console.log('attendance mock_location status check passed');
}

main().catch(error => { console.error(error); process.exit(1); });
