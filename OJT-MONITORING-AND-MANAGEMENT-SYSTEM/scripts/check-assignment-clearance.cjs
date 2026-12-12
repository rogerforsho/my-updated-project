// Isolated PostgreSQL check. Never loads .env or contacts Supabase.
// A signed-in user cannot insert a placement for a student whose Pre-deployment Requirements are not cleared.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.reports (report_id serial PRIMARY KEY, student_id uuid, report_type text, status text);
    CREATE TABLE public.student_assignments (assignment_id serial PRIMARY KEY, student_id uuid, assignment_status text);
    GRANT USAGE ON SCHEMA public, auth TO authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
    GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;
  `);
  const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261212000500_assignment_requires_clearance.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration); // reapplying must be safe

  const approve = (student, types, status = 'approved') =>
    db.exec(types.map(t => `INSERT INTO public.reports(student_id, report_type, status) VALUES ('${id(student)}', '${t}', '${status}');`).join('\n'));
  const asCoordinator = sql => db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','${id(99)}',false); SET ROLE authenticated; ${sql}; RESET ROLE;`);
  const place = student => asCoordinator(`INSERT INTO public.student_assignments(student_id, assignment_status) VALUES ('${id(student)}', 'active')`);
  const FOUR = ['OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver'];
  let checks = 0;

  await assert.rejects(() => place(1), /4\/4 approved/); checks++;                                  // no documents
  await approve(2, FOUR.slice(0, 2)); await assert.rejects(() => place(2), /4\/4 approved/); checks++; // 2 of 4
  await approve(3, FOUR, 'submitted'); await assert.rejects(() => place(3), /4\/4 approved/); checks++; // all four, none approved
  await approve(4, FOUR); await place(4); checks++;                                                    // four approved
  await approve(5, ['Pre-deployment Requirements']); await place(5); checks++;                         // one approved combined file
  await approve(6, ['Pre-deployment Requirements'], 'rejected'); await assert.rejects(() => place(6), /4\/4 approved/); checks++;
  await approve(7, ['Parent/Guardian Consent Waiver', 'Medical Certificate', 'Pre-OJT Orientation Certificate', 'Endorsement Letter']);
  await place(7); checks++;                                                                            // legacy four
  await approve(8, FOUR.map(t => ` ${t.toUpperCase()} `)); await place(8); checks++;                   // trim and case do not matter

  // The service role (web server jobs, seeds) has no signed-in user and is not blocked.
  await db.exec(`RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SET ROLE service_role; INSERT INTO public.student_assignments(student_id, assignment_status) VALUES ('${id(1)}', 'active'); RESET ROLE;`); checks++;

  console.log(`PASS: ${checks} checks. A placement needs cleared Pre-deployment Requirements for any signed-in user; the service role is unaffected.`);
}

main().catch(error => { console.error(error); process.exit(1); });
