// Isolated PostgreSQL check for the Advisor role (ADR 0013). No network, no .env.
// Loads the real migration into a minimal fixture schema with role-specific legacy
// policies like production, then proves: advisors see only their active advisees,
// cannot write, Coordinators assign only inside their scope, messaging is link-gated.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  let checks = 0;
  const ok = () => { checks++; };

  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth; CREATE SCHEMA private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.users (
      user_id uuid PRIMARY KEY, full_name text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
      role text NOT NULL, account_status text NOT NULL DEFAULT 'active',
      account_category text GENERATED ALWAYS AS (CASE WHEN role = 'Coordinator' THEN 'OJT Staff' ELSE role END) STORED,
      CONSTRAINT users_role_check CHECK (role IN ('Student','Coordinator','Supervisor','Admin')));
    CREATE FUNCTION public.course_department(c text) RETURNS text LANGUAGE sql IMMUTABLE AS
      $$ SELECT CASE WHEN c IN ('BSIT') THEN 'ICS' WHEN c IN ('BSBA') THEN 'IBE' END $$;
    CREATE TABLE public.students (student_id uuid PRIMARY KEY, user_id uuid UNIQUE, student_number text, course text, status text DEFAULT 'active');
    CREATE TABLE public.staff_capability_grants (user_id uuid, capability text, department_scope text, revoked_at timestamptz);
    CREATE TABLE public.student_assignments (student_id uuid, supervisor_id uuid, assignment_status text);
    CREATE TABLE public.supervisors (supervisor_id uuid, user_id uuid);
    INSERT INTO public.supervisors VALUES ('${id(9)}', '${id(9)}');
    -- Stand-in with the real signature; 20261205000600 replaces it with the full definition under test.
    CREATE FUNCTION private.can_read_private_document(p_name text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
    CREATE TABLE public.attendance (student_id uuid, time_in timestamptz, attendance_date date DEFAULT current_date);
    CREATE TABLE public.internship_progress (student_id uuid);
    CREATE TABLE public.reports (report_id uuid PRIMARY KEY, student_id uuid, report_type text, status text, remarks text);
    CREATE TABLE public.notifications (notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_user_id uuid, receiver_user_id uuid, message text, status text NOT NULL DEFAULT 'unread');
    CREATE TABLE public.auth_rate_limits (action text, subject_hash text, window_start timestamptz, attempts int NOT NULL DEFAULT 0, PRIMARY KEY (action, subject_hash, window_start));
    CREATE TABLE public.audit_logs (log_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_user_id uuid, action text, entity_type text, entity_id text, details jsonb);

    CREATE FUNCTION private.get_my_role() RETURNS text LANGUAGE sql SECURITY DEFINER STABLE SET row_security = off AS
      $$ SELECT role FROM public.users WHERE user_id = auth.uid() AND account_status = 'active' $$;
    CREATE FUNCTION private.staff_has_course(c text) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET row_security = off AS
      $$ SELECT EXISTS (SELECT 1 FROM public.users u JOIN public.staff_capability_grants g ON g.user_id = u.user_id
         WHERE u.user_id = auth.uid() AND u.role = 'Coordinator' AND u.account_status = 'active' AND g.revoked_at IS NULL
           AND g.department_scope = public.course_department(c)) $$;
    CREATE FUNCTION private.staff_has_department(d text) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET row_security = off AS
      $$ SELECT EXISTS (SELECT 1 FROM public.staff_capability_grants g WHERE g.user_id = auth.uid() AND g.revoked_at IS NULL AND g.department_scope = d) $$;
    CREATE FUNCTION private.staff_has_student(sid uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET row_security = off AS
      $$ SELECT EXISTS (SELECT 1 FROM public.students s WHERE s.student_id = sid AND private.staff_has_course(s.course)) $$;

    -- Legacy policies are role-specific, as in production.
    ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.student_assignments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.internship_progress ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
    CREATE POLICY users_read_own ON public.users FOR SELECT USING (user_id = auth.uid());
    CREATE POLICY coordinator_admin_read_users ON public.users FOR SELECT USING (private.get_my_role() IN ('Coordinator','Admin'));
    CREATE POLICY student_read_own ON public.students FOR SELECT USING (user_id = auth.uid());
    CREATE POLICY coordinator_read_students ON public.students FOR SELECT USING (private.get_my_role() IN ('Coordinator','Admin'));
    CREATE POLICY coordinator_update_reports ON public.reports FOR UPDATE USING (private.get_my_role() = 'Coordinator');
    CREATE POLICY coordinator_read_reports ON public.reports FOR SELECT USING (private.get_my_role() = 'Coordinator');
    CREATE POLICY read_own_notifications ON public.notifications FOR SELECT USING (receiver_user_id = auth.uid());
    CREATE POLICY coordinator_read_attendance ON public.attendance FOR SELECT USING (private.get_my_role() = 'Coordinator');

    INSERT INTO public.users (user_id, full_name, role) VALUES
      ('${id(1)}','Coord ICS','Coordinator'), ('${id(2)}','Coord IBE','Coordinator'),
      ('${id(5)}','Student A','Student'), ('${id(6)}','Student B','Student'), ('${id(7)}','Student C','Student'),
      ('${id(8)}','Student D','Student'), ('${id(9)}','Supervisor','Supervisor');
    INSERT INTO public.staff_capability_grants VALUES
      ('${id(1)}','academic_workflows','ICS',NULL), ('${id(2)}','academic_workflows','IBE',NULL);
    INSERT INTO public.students (student_id, user_id, student_number, course) VALUES
      ('${id(15)}','${id(5)}','A','BSIT'), ('${id(16)}','${id(6)}','B','BSIT'),
      ('${id(17)}','${id(7)}','C','BSIT'), ('${id(18)}','${id(8)}','D','BSBA');
    INSERT INTO public.reports VALUES
      ('${id(25)}','${id(15)}','Endorsement Letter','rejected','coordinator note'),
      ('${id(26)}','${id(16)}','Endorsement Letter','submitted',NULL),
      ('${id(27)}','${id(17)}','Endorsement Letter','submitted',NULL);
    INSERT INTO public.attendance VALUES ('${id(15)}', now(), '2026-12-01'), ('${id(15)}', now(), '2026-12-03'), ('${id(16)}', now(), '2026-12-02'), ('${id(17)}', now(), '2026-12-04');
    INSERT INTO public.student_assignments VALUES ('${id(15)}','${id(9)}','active'), ('${id(17)}','${id(9)}','active');

    GRANT USAGE ON SCHEMA public, auth, private TO authenticated, anon, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO authenticated, anon;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO authenticated, anon;
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  `);

  // Section column on the fixture students table is added by the migration; seed after.
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000200_advisor_role.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000400_advisor_assignment_view.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000500_advisee_last_time_in.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000600_advisor_document_access.sql'), 'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261205000700_advisor_rate_limit_actions.sql'), 'utf8'));
  await db.exec(`
    UPDATE public.students SET section = '4A' WHERE student_id IN ('${id(15)}','${id(16)}');
    UPDATE public.students SET section = '4B' WHERE student_id = '${id(17)}';
    INSERT INTO public.users (user_id, full_name, role) VALUES
      ('${id(3)}','Prof Santos','Advisor'), ('${id(4)}','Prof Reyes','Advisor'), ('${id(10)}','Prof IBE','Advisor');
    INSERT INTO public.advisors (user_id, department) VALUES ('${id(3)}','ICS'), ('${id(4)}','ICS'), ('${id(10)}','IBE');
    GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  `);

  const as = async (n, query) => {
    await db.exec(`RESET ROLE; SET ROLE authenticated; SET request.jwt.claim.sub = '${id(n)}'`);
    return (await db.query(query)).rows;
  };
  const asService = async query => {
    await db.exec('RESET ROLE; SET ROLE service_role');
    return (await db.query(query)).rows;
  };
  const count = async (n, table, expected, where = '') => {
    const rows = await as(n, `SELECT count(*)::int AS n FROM ${table} ${where}`);
    assert.equal(rows[0].n, expected, `user ${n} / ${table}`); ok();
  };
  const denied = async (n, query) => { await assert.rejects(() => as(n, query)); ok(); };

  // 1. Role label and constraint
  assert.equal((await db.query(`SELECT account_category FROM public.users WHERE user_id = '${id(3)}'`)).rows[0].account_category, 'OJT Advisor'); ok();
  await assert.rejects(() => db.query(`INSERT INTO public.users (user_id, role) VALUES ('${id(99)}','Dean')`)); ok();

  // 2. Before any assignment an advisor sees nothing but themselves
  await count(3, 'public.students', 0);
  await count(3, 'public.reports', 0);
  await count(3, 'public.users', 1);

  // 3. Assignment authority
  assert.equal((await as(1, `SELECT public.assign_advisor(ARRAY['${id(15)}','${id(16)}']::uuid[], '${id(3)}') AS n`))[0].n, 2); ok();
  assert.equal((await as(1, `SELECT public.assign_advisor(ARRAY['${id(15)}']::uuid[], '${id(3)}') AS n`))[0].n, 0, 'idempotent'); ok();
  await denied(2, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(4)}')`);       // IBE coordinator, ICS student
  await denied(1, `SELECT public.assign_advisor(ARRAY['${id(18)}']::uuid[], '${id(3)}')`);       // outside scope
  await denied(1, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(10)}')`);      // advisor in another department
  await denied(1, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(5)}')`);       // not an advisor
  await denied(3, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(3)}')`);       // advisor cannot assign
  await denied(5, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(3)}')`);       // student cannot
  await denied(9, `SELECT public.assign_advisor(ARRAY['${id(17)}']::uuid[], '${id(3)}')`);       // supervisor cannot
  assert.equal((await as(1, `SELECT public.assign_advisor_by_section('BSIT', '4b', '${id(4)}') AS n`))[0].n, 1); ok(); // case-insensitive
  assert.equal((await as(1, `SELECT public.assign_advisor_by_section('BSIT', '4A', '${id(4)}') AS n`))[0].n, 0, 'only unassigned'); ok();
  // An out-of-scope Coordinator matches no students, so nothing is reassigned.
  assert.equal((await as(2, `SELECT public.assign_advisor_by_section('BSIT', '4A', '${id(4)}', false) AS n`))[0].n, 0); ok();
  await db.exec('RESET ROLE');
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.audit_logs WHERE action = 'advisor_assigned'`)).rows[0].n, 3); ok();

  // 4. Advisor sees only active advisees
  await count(3, 'public.students', 2);
  await count(3, 'public.users', 3);
  await count(3, 'public.reports', 2);
  await count(3, 'public.attendance', 3); // A has two rows, B one; C belongs to another advisor
  await count(3, 'public.student_assignments', 1);
  await count(3, 'public.reports', 0, `WHERE student_id = '${id(17)}'`);
  await count(4, 'public.students', 1);
  await count(5, 'public.students', 1); // a student still sees only self
  await count(5, 'public.advisor_students', 1);
  await count(9, 'public.students', 0);

  // 4b. The overview view keeps the caller's RLS and shows only the active advisor
  await count(1, 'public.advisor_assignment_overview', 4);
  await count(1, 'public.advisor_assignment_overview', 1, 'WHERE advisor_user_id IS NULL'); // D is unassigned
  await count(3, 'public.advisor_assignment_overview', 2);
  await count(4, 'public.advisor_assignment_overview', 1);
  await count(5, 'public.advisor_assignment_overview', 1);
  await count(9, 'public.advisor_assignment_overview', 0);
  await assert.rejects(async () => { await db.exec('RESET ROLE; SET ROLE anon'); await db.query('SELECT * FROM public.advisor_assignment_overview'); }); ok();

  // 4c. Last time-in is aggregated under the caller's RLS: an advisor sees only advisees
  assert.deepEqual((await as(3, 'SELECT student_id, last_time_in::text AS d FROM public.advisee_last_time_in() ORDER BY 1')).map(r => [r.student_id, r.d]),
    [[id(15), '2026-12-03'], [id(16), '2026-12-02']]); ok();
  assert.deepEqual((await as(4, 'SELECT student_id, last_time_in::text AS d FROM public.advisee_last_time_in()')).map(r => [r.student_id, r.d]),
    [[id(17), '2026-12-04']]); ok();
  assert.equal((await as(9, 'SELECT * FROM public.advisee_last_time_in()')).length, 0); ok();

  // 4d. Document storage: an advisor opens only advisee documents; the older branches still work
  const canRead = async (n, owner) => (await as(n, `SELECT private.can_read_private_document('${id(owner)}/doc.pdf') AS ok`))[0].ok;
  assert.equal(await canRead(3, 5), true, 'advisor, own advisee A'); ok();
  assert.equal(await canRead(3, 7), false, 'advisor, advisee of another advisor'); ok();
  assert.equal(await canRead(4, 5), false, 'other advisor'); ok();
  assert.equal(await canRead(5, 5), true, 'student, own document'); ok();
  assert.equal(await canRead(5, 6), false, 'student, another student'); ok();
  assert.equal(await canRead(1, 5), true, 'coordinator in scope'); ok();
  assert.equal(await canRead(1, 8), false, 'coordinator out of scope'); ok();
  assert.equal(await canRead(9, 5), true, 'supervisor with an active assignment'); ok();
  assert.equal(await canRead(9, 6), false, 'supervisor without one'); ok();

  // 4e. Rate-limit allow-list: the new actions work, the old ones still do, unknown ones are refused, the limit bites
  const hash = 'a'.repeat(64);
  const claim = action => asService(`SELECT public.claim_auth_rate_limit('${action}', '${hash}', 2, 60) AS ok`).then(r => r[0].ok);
  assert.equal(await claim('advisor_message'), true); ok();
  assert.equal(await claim('advisor_message'), true); ok();
  assert.equal(await claim('advisor_message'), false, 'third call within the window is refused'); ok();
  assert.equal(await claim('advisor_broadcast'), true); ok();
  assert.equal(await claim('group_chat_post'), true, 'existing action still allowed'); ok();
  await assert.rejects(() => claim('advisor_everything')); ok();

  // 5. Advisors cannot write anything directly
  assert.equal((await as(3, `UPDATE public.reports SET status = 'approved' RETURNING report_id`)).length, 0); ok();
  assert.equal((await as(3, `UPDATE public.students SET course = 'BSBA' RETURNING student_id`)).length, 0); ok();
  assert.equal((await as(3, `UPDATE public.users SET account_status = 'inactive' WHERE user_id = '${id(5)}' RETURNING user_id`)).length, 0); ok();
  await denied(3, `INSERT INTO public.attendance VALUES ('${id(15)}', now())`);
  await denied(3, `INSERT INTO public.advisor_students (student_id, advisor_user_id) VALUES ('${id(17)}','${id(3)}')`);
  await denied(3, `UPDATE public.advisor_students SET ended_at = now()`);

  // 6. Feedback never changes status
  await as(3, `SELECT public.advisor_add_document_feedback('${id(25)}', 'Please re-sign the letter')`);
  await db.exec('RESET ROLE');
  const fb = (await db.query(`SELECT status, remarks, advisor_feedback, advisor_feedback_by FROM public.reports WHERE report_id = '${id(25)}'`)).rows[0];
  assert.deepEqual([fb.status, fb.remarks, fb.advisor_feedback, fb.advisor_feedback_by], ['rejected', 'coordinator note', 'Please re-sign the letter', id(3)]); ok();
  await count(5, 'public.notifications', 1);
  await denied(3, `SELECT public.advisor_add_document_feedback('${id(27)}', 'not mine')`);
  await denied(3, `SELECT public.advisor_add_document_feedback('${id(25)}', '   ')`);
  await denied(4, `SELECT public.advisor_add_document_feedback('${id(25)}', 'x')`);

  // 7. Messaging: only through the link, only via service_role
  await denied(3, `SELECT * FROM public.post_advisor_message('${id(3)}', '${id(15)}', 'hi')`); // authenticated cannot call
  const post = (sender, student, text, kind = 'message', client = 'NULL') =>
    asService(`SELECT * FROM public.post_advisor_message('${id(sender)}', '${id(student)}', '${text}', '${kind}', ${client})`);
  const first = (await post(3, 15, 'Hello Student A', 'message', `'${id(40)}'`))[0]; ok();
  const again = (await post(3, 15, 'Hello Student A', 'message', `'${id(40)}'`))[0];
  assert.equal(again.message_id, first.message_id, 'client_id is idempotent'); ok();
  await post(5, 15, 'Hi Prof');
  await assert.rejects(() => post(4, 15, 'not their advisor')); ok();
  await assert.rejects(() => post(9, 15, 'supervisor')); ok();
  await assert.rejects(() => post(6, 15, 'another student')); ok();
  await assert.rejects(() => post(5, 15, 'student broadcast', 'broadcast')); ok();
  await assert.rejects(() => post(5, 18, 'no advisor')); ok();
  await assert.rejects(() => post(3, 15, '   ')); ok();
  await count(3, 'public.advisor_messages', 2);
  await count(5, 'public.advisor_messages', 2);
  await count(6, 'public.advisor_messages', 0);
  await count(4, 'public.advisor_messages', 0);
  await count(9, 'public.advisor_messages', 0);
  await denied(3, `INSERT INTO public.advisor_messages (conversation_id, content) VALUES ('${first.conversation_id}', 'x')`);
  await as(5, `SELECT public.mark_advisor_conversation_read('${first.conversation_id}')`); ok();
  await denied(6, `SELECT public.mark_advisor_conversation_read('${first.conversation_id}')`);

  // 8. Broadcast reaches active advisees only, once
  const sent = (await asService(`SELECT public.broadcast_advisor_message('${id(3)}', 'Submit your waiver by Friday', '${id(41)}') AS n`))[0].n;
  assert.equal(sent, 2); ok();
  await asService(`SELECT public.broadcast_advisor_message('${id(3)}', 'Submit your waiver by Friday', '${id(41)}')`);
  await count(3, 'public.advisor_messages', 4);                       // A: 2 chat + 1 broadcast, B: 1 broadcast
  await count(3, 'public.advisor_messages', 2, `WHERE kind = 'broadcast'`); // the replay did not double-post
  await assert.rejects(() => asService(`SELECT public.broadcast_advisor_message('${id(5)}', 'student broadcast')`)); ok();

  // 9. Reassignment ends access but the student keeps history
  await as(1, `SELECT public.assign_advisor(ARRAY['${id(15)}']::uuid[], '${id(4)}')`);
  await count(3, 'public.students', 1);
  await count(3, 'public.advisor_messages', 1); // only B's broadcast remains reachable
  await count(4, 'public.students', 2);
  await count(4, 'public.advisor_messages', 0);
  await count(5, 'public.advisor_messages', 3);  // history stays readable to the student
  await count(5, 'public.advisor_students', 1);  // students see only the active link
  await assert.rejects(() => post(3, 15, 'no longer mine')); ok();
  await post(4, 15, 'Now I am your advisor');
  await count(5, 'public.advisor_messages', 4);

  // 10. Advisor with active advisees cannot be deactivated
  await db.exec('RESET ROLE');
  await assert.rejects(() => db.query(`UPDATE public.users SET account_status = 'inactive' WHERE user_id = '${id(3)}'`)); ok();
  await as(1, `SELECT public.unassign_advisor('${id(16)}')`);
  await db.exec(`RESET ROLE; UPDATE public.users SET account_status = 'inactive' WHERE user_id = '${id(3)}'`); ok();
  await count(3, 'public.students', 0); // inactive advisor loses all reads
  await denied(2, `SELECT public.unassign_advisor('${id(15)}')`);

  // 11. Anonymous users reach nothing
  await db.exec('RESET ROLE; SET ROLE anon');
  await assert.rejects(() => db.query('SELECT public.assign_advisor(ARRAY[]::uuid[], NULL)')); ok();

  await db.close();
  console.log(`PASS: ${checks} advisor role checks against the real migration; no remote database used.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
