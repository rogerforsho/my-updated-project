const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [COORD, OUTSIDER, STUDENT, SUP] = [id(1), id(2), id(3), id(4)];
const [J_OLD, J_NEW, R_OLD, R_SUBMITTED] = [id(11), id(12), id(13), id(14)];

async function main() {
  const migration = fs.readFileSync(
    path.join(__dirname, '..', 'supabase/migrations/20261212000400_coordinator_override_stuck_document.sql'), 'utf8');
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 43 $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text, account_status text);
    CREATE TABLE public.students(student_id uuid PRIMARY KEY, course text);
    CREATE TABLE public.staff_capability_grants(user_id uuid, department_scope text, capability text, revoked_at timestamptz);
    CREATE FUNCTION private.staff_has_student(p_student_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT EXISTS (SELECT 1 FROM public.students s JOIN public.staff_capability_grants g
        ON g.department_scope = s.course WHERE s.student_id = p_student_id
        AND g.user_id = auth.uid() AND g.capability = 'academic_workflows' AND g.revoked_at IS NULL) $$;
    CREATE TABLE public.reports(report_id uuid PRIMARY KEY, student_id uuid, report_type text, status text,
      remarks text, submission_date timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
      supervisor_feedback text, supervisor_endorsed_at timestamptz, supervisor_decision text,
      supervisor_decided_by uuid, supervisor_decided_at timestamptz);
    CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id uuid, details jsonb);
    INSERT INTO public.users VALUES ('${COORD}','Coordinator','active'),('${OUTSIDER}','Coordinator','active'),
      ('${STUDENT}','Student','active'),('${SUP}','Supervisor','active');
    INSERT INTO public.students VALUES ('${STUDENT}','ICS');
    INSERT INTO public.staff_capability_grants VALUES ('${COORD}','ICS','academic_workflows',NULL),
      ('${OUTSIDER}','IBE','academic_workflows',NULL);
    INSERT INTO public.reports(report_id, student_id, report_type, status, submission_date, updated_at) VALUES
      ('${J_OLD}','${STUDENT}','Weekly Journal','submitted', now() - interval '10 days', now() - interval '10 days'),
      ('${J_NEW}','${STUDENT}','Weekly Journal','submitted', now() - interval '1 day', now() - interval '1 day'),
      ('${R_OLD}','${STUDENT}','Resume','reviewed', now() - interval '10 days', now() - interval '10 days'),
      ('${R_SUBMITTED}','${STUDENT}','Resume','submitted', now() - interval '10 days', now() - interval '10 days');
  `);
  await db.exec(migration);

  const call = async (uid, rid, decision, reason) => {
    await db.exec(`SELECT set_config('request.jwt.claim.sub', '${uid}', false)`);
    try {
      await db.query('SELECT public.coordinator_override_stuck_document($1,$2,$3)', [rid, decision, reason]);
      return null;
    } catch (e) { return e.code ?? e.message; }
  };
  const reason = 'Supervisor unreachable for two weeks';

  assert.equal(await call(OUTSIDER, J_OLD, 'approved', reason), '42501', 'out-of-department denied');
  assert.equal(await call(STUDENT, J_OLD, 'approved', reason), '42501', 'non-coordinator denied');
  assert.equal(await call(COORD, J_OLD, 'approved', 'short'), '22023', 'short reason rejected');
  assert.equal(await call(COORD, J_OLD, 'maybe', reason), '22023', 'bad decision rejected');
  assert.equal(await call(COORD, J_NEW, 'approved', reason), '55000', 'fresh journal is not stuck');
  assert.equal(await call(COORD, R_SUBMITTED, 'approved', reason), '23505', 'submitted requirement is not an override case');

  assert.equal(await call(COORD, J_OLD, 'approved', reason), null);
  assert.equal(await call(COORD, J_OLD, 'approved', reason), '23505', 'double decision rejected');
  assert.equal(await call(COORD, R_OLD, 'rejected', reason), null);

  const j = (await db.query('SELECT supervisor_decision, supervisor_decided_by FROM public.reports WHERE report_id=$1', [J_OLD])).rows[0];
  assert.deepEqual(j, { supervisor_decision: 'approved', supervisor_decided_by: COORD });
  const r = (await db.query('SELECT status FROM public.reports WHERE report_id=$1', [R_OLD])).rows[0];
  assert.equal(r.status, 'rejected');
  const audit = (await db.query("SELECT entity_id, details FROM public.audit_logs WHERE action='DOCUMENT_COORDINATOR_OVERRIDE'")).rows;
  assert.equal(audit.length, 2, 'one audit row per successful override, none for failures');
  assert.equal(audit[0].details.override_reason, reason);
  console.log('coordinator document override checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
