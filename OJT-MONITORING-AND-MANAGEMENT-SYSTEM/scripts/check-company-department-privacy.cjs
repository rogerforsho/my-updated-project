// Isolated PostgreSQL check: a company belongs to the department that created it. A Coordinator sees, edits and deletes
// only their own department's companies and branches; legacy rows are backfilled from placements and audit logs.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const sql = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261201000100_company_department_ownership.sql'), 'utf8');
  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const ICS_COORD = id(901), IBE_COORD = id(902), DUAL_COORD = id(903), ADMIN = id(904), SUPERVISOR = id(905);
  const ICS_STUDENT = id(11), IBE_STUDENT = id(12), ICS_STUDENT_2 = id(13), IBE_STUDENT_2 = id(14);
  const A = id(101), B = id(102), C = id(103), D = id(104), E = id(105), F = id(106);

  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA private; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text, account_status text DEFAULT 'active');
    CREATE TABLE public.students(student_id uuid PRIMARY KEY, user_id uuid, course text);
    CREATE TABLE public.staff_capability_grants(user_id uuid, capability text, department_scope text, revoked_at timestamptz);
    CREATE TABLE public.audit_logs(actor_user_id uuid, action text, entity_type text, entity_id text, details jsonb);
    CREATE TABLE public.notifications(receiver_user_id uuid, message text, status text, notification_date timestamptz);
    CREATE TABLE public.companies(
      company_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_name text NOT NULL, address text NOT NULL DEFAULT 'x',
      contact_person text NOT NULL DEFAULT 'x', contact_email text NOT NULL DEFAULT 'x', contact_number text NOT NULL DEFAULT 'x',
      status text NOT NULL DEFAULT 'active', latitude numeric, longitude numeric, geofence_radius_meters integer, geofence_enabled boolean);
    CREATE TABLE public.company_branches(
      branch_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES public.companies ON DELETE CASCADE,
      branch_name text, address text, latitude numeric, longitude numeric, geofence_radius_meters integer, geofence_enabled boolean,
      is_primary boolean DEFAULT false, updated_at timestamptz);
    CREATE TABLE public.student_assignments(student_id uuid, company_id uuid, assignment_status text);
    CREATE TABLE public.practicum_schedules(student_id uuid, company_id uuid, status text);
    CREATE TABLE public.company_requests(
      request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, requested_company_name text, company_address text,
      contact_person text, contact_email text, contact_number text, requested_branch_name text, branch_address text,
      status text DEFAULT 'pending', feedback text, reviewed_by uuid, company_id uuid, branch_id uuid);
    CREATE FUNCTION public.ojt_security_revision() RETURNS integer LANGUAGE sql AS $$ SELECT 46 $$;
    CREATE FUNCTION public.course_department(p_course text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
      SELECT CASE WHEN upper(p_course) LIKE ANY (ARRAY['%BSIT%','%BS-CPE%']) THEN 'ICS'
                  WHEN upper(p_course) LIKE ANY (ARRAY['%BSBA%','%BSENTREP%']) THEN 'IBE' END $$;
    CREATE FUNCTION private.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET row_security = off AS $$
      SELECT role FROM public.users WHERE user_id = auth.uid() $$;
    CREATE FUNCTION private.staff_has_department(p_department text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET row_security = off AS $$
      SELECT EXISTS (SELECT 1 FROM public.users u JOIN public.staff_capability_grants g ON g.user_id = u.user_id
        WHERE u.user_id = auth.uid() AND u.role = 'Coordinator' AND g.capability = 'academic_workflows' AND g.revoked_at IS NULL
          AND g.department_scope = upper(trim(p_department))) $$;
    CREATE FUNCTION private.staff_has_student(p_student_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET row_security = off AS $$
      SELECT EXISTS (SELECT 1 FROM public.students s WHERE s.student_id = p_student_id
        AND private.staff_has_department(public.course_department(s.course))) $$;
    -- Stands in for create_primary_company_branch.
    CREATE FUNCTION public.fixture_primary_branch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET row_security = off AS $$
      BEGIN INSERT INTO public.company_branches(company_id, branch_name, address, is_primary) VALUES (NEW.company_id, 'Main', NEW.address, true); RETURN NEW; END $$;
    CREATE TRIGGER fixture_primary_branch AFTER INSERT ON public.companies FOR EACH ROW EXECUTE FUNCTION public.fixture_primary_branch();
    GRANT USAGE ON SCHEMA auth, private TO authenticated, service_role;
    GRANT SELECT ON public.users, public.students, public.staff_capability_grants TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.companies, public.company_branches TO authenticated;
    GRANT SELECT, UPDATE ON public.company_requests TO authenticated;
    GRANT SELECT, INSERT ON public.audit_logs, public.notifications TO authenticated;

    INSERT INTO public.users(user_id, role) VALUES
      ('${ICS_COORD}', 'Coordinator'), ('${IBE_COORD}', 'Coordinator'), ('${DUAL_COORD}', 'Coordinator'),
      ('${ADMIN}', 'Admin'), ('${SUPERVISOR}', 'Supervisor'),
      ('${id(21)}', 'Student'), ('${id(22)}', 'Student'), ('${id(23)}', 'Student'), ('${id(24)}', 'Student');
    INSERT INTO public.students VALUES ('${ICS_STUDENT}', '${id(21)}', 'BSIT'), ('${IBE_STUDENT}', '${id(22)}', 'BSENTREP'),
      ('${ICS_STUDENT_2}', '${id(23)}', 'BSIT'), ('${IBE_STUDENT_2}', '${id(24)}', 'BSBA-HRM');
    INSERT INTO public.staff_capability_grants VALUES
      ('${ICS_COORD}', 'academic_workflows', 'ICS', NULL), ('${IBE_COORD}', 'academic_workflows', 'IBE', NULL),
      ('${DUAL_COORD}', 'academic_workflows', 'ICS', NULL), ('${DUAL_COORD}', 'academic_workflows', 'IBE', NULL);

    -- Legacy companies, created before the column existed.
    INSERT INTO public.companies(company_id, company_name) VALUES
      ('${A}', 'A placed ICS'), ('${B}', 'B placed IBE'), ('${C}', 'C placed both'),
      ('${D}', 'Acme'), ('${E}', 'E no evidence'), ('${F}', 'F made by dual');
    INSERT INTO public.student_assignments VALUES
      ('${ICS_STUDENT}', '${A}', 'active'), ('${IBE_STUDENT}', '${B}', 'active'),
      ('${ICS_STUDENT}', '${C}', 'completed'), ('${IBE_STUDENT}', '${C}', 'active');
    INSERT INTO public.audit_logs(actor_user_id, action, entity_type, entity_id) VALUES
      ('${ICS_COORD}', 'COMPANY_CREATED', 'company', '${D}'), ('${DUAL_COORD}', 'COMPANY_CREATED', 'company', '${F}');

    ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.company_branches ENABLE ROW LEVEL SECURITY;
    -- Deliberately broad legacy policies: the restrictive department boundary must still win.
    CREATE POLICY read_active_companies ON public.companies FOR SELECT USING (status = 'active' OR private.get_my_role() IN ('Coordinator', 'Admin'));
    CREATE POLICY coordinator_write_companies ON public.companies FOR ALL TO authenticated USING (private.get_my_role() = 'Coordinator') WITH CHECK (private.get_my_role() = 'Coordinator');
    CREATE POLICY branches_read ON public.company_branches FOR SELECT TO authenticated USING (true);
    -- Like 20261129062904: any granted Coordinator may create branches for any active company.
    CREATE POLICY branches_create_any ON public.company_branches FOR INSERT TO authenticated WITH CHECK (private.get_my_role() = 'Coordinator');
  `);
  await db.exec(sql);
  await db.exec(sql); // Idempotent retry.

  let checks = 0;
  async function asUser(uid, query) {
    await db.exec(`RESET ROLE; SET ROLE authenticated; SET test.uid = '${uid}'`);
    return (await db.query(query)).rows;
  }
  async function names(uid, table = 'companies', col = 'company_name') {
    return (await asUser(uid, `SELECT ${col} AS n FROM public.${table} ORDER BY 1`)).map(r => r.n);
  }
  const reject = async (uid, query, label) => {
    await assert.rejects(() => asUser(uid, query), label);
    checks++;
  };
  const same = (actual, expected, label) => { assert.deepEqual(actual, expected, label); checks++; };

  // Backfill: placements decide, then the single-department creator; the rest stay shared (NULL).
  await db.exec('RESET ROLE');
  const dept = (await db.query('SELECT company_name AS n, department AS d FROM public.companies ORDER BY 1')).rows;
  same(Object.fromEntries(dept.map(r => [r.n, r.d])), {
    'A placed ICS': 'ICS', 'B placed IBE': 'IBE', 'C placed both': null, Acme: 'ICS', 'E no evidence': null, 'F made by dual': null,
  }, 'backfill');

  // Visibility: a department's own companies plus unassigned legacy ones, never the other department's.
  same(await names(ICS_COORD), ['A placed ICS', 'Acme', 'C placed both', 'E no evidence', 'F made by dual'], 'ICS Coordinator');
  same(await names(IBE_COORD), ['B placed IBE', 'C placed both', 'E no evidence', 'F made by dual'], 'IBE Coordinator');
  same((await names(DUAL_COORD)).length, 6, 'a Coordinator granted both departments sees both');
  same((await names(ICS_COORD, 'company_branches', 'branch_name')).length, 5, 'branches follow the company');
  same((await names(IBE_COORD, 'company_branches', 'branch_name')).length, 4, 'branches follow the company (IBE)');
  same((await names(ADMIN)).length, 6, 'Super Admin is not narrowed by this rule');
  same((await names(id(21))).length, 6, 'students still read active companies');
  same((await names(SUPERVISOR)).length, 6, 'Supervisors still read active companies');

  // Writes: hidden rows cannot be edited or deleted; a new company needs a department the Coordinator holds.
  same((await asUser(ICS_COORD, `UPDATE public.companies SET address = 'hacked' WHERE company_id = '${B}' RETURNING 1`)).length, 0, 'cannot edit other department');
  same((await asUser(ICS_COORD, `DELETE FROM public.companies WHERE company_id = '${B}' RETURNING 1`)).length, 0, 'cannot delete other department');
  same((await asUser(ICS_COORD, `UPDATE public.companies SET address = 'ok' WHERE company_id = '${A}' RETURNING 1`)).length, 1, 'can edit own department');
  await asUser(ICS_COORD, `INSERT INTO public.companies(company_name, department) VALUES ('New ICS co', 'ICS')`); checks++;
  await reject(ICS_COORD, `INSERT INTO public.companies(company_name, department) VALUES ('Sneaky', 'IBE')`, 'cannot create for another department');
  // The app deployed before this migration sends no department: a one-department Coordinator gets theirs, a two-department one must choose.
  await asUser(ICS_COORD, `INSERT INTO public.companies(company_name) VALUES ('Old app co')`);
  same(await db.query(`SELECT department AS d FROM public.companies WHERE company_name = 'Old app co'`).then(r => r.rows[0].d), 'ICS', 'department defaults to the single granted one'); 
  await reject(DUAL_COORD, `INSERT INTO public.companies(company_name) VALUES ('Ownerless')`, 'a Coordinator holding both departments must choose');
  await asUser(DUAL_COORD, `INSERT INTO public.companies(company_name, department) VALUES ('New IBE co', 'IBE')`); checks++;
  same(await names(IBE_COORD).then(n => n.includes('New ICS co')), false, 'IBE cannot see a new ICS company');
  same(await names(ICS_COORD).then(n => n.includes('New IBE co')), false, 'ICS cannot see a new IBE company');
  same((await asUser(ICS_COORD, `SELECT 1 FROM public.company_branches WHERE company_id = '${B}'`)).length, 0, 'other department branch is hidden');
  await asUser(ICS_COORD, `INSERT INTO public.company_branches(company_id, branch_name) VALUES ('${A}', 'Second site')`); checks++;
  await reject(ICS_COORD, `INSERT INTO public.company_branches(company_id, branch_name) VALUES ('${B}', 'Sneaky site')`, 'cannot add a branch to another department company');
  await reject(ICS_COORD, `UPDATE public.companies SET department = 'IBE' WHERE company_id = '${A}'`, 'department cannot be handed to the other department');
  await db.exec('RESET ROLE');
  await assert.rejects(() => db.exec(`UPDATE public.companies SET department = 'IBE' WHERE company_id = '${A}'`), 'department is fixed once set, even for the service role'); checks++;
  await db.exec(`UPDATE public.companies SET department = 'ICS' WHERE company_id = '${E}'`); checks++; // a legacy company can be assigned once

  // HTE request approval: the new company takes the student's department; duplicates are checked per department.
  const [r1, r2, r3] = (await db.query(`
    INSERT INTO public.company_requests(student_id, requested_company_name, company_address, contact_person, contact_email, contact_number, requested_branch_name, branch_address)
    VALUES ('${IBE_STUDENT_2}', 'Acme', 'a', 'p', 'E@x.test', 'n', 'b', 'a'),
           ('${ICS_STUDENT_2}', 'Acme', 'a', 'p', 'e@x.test', 'n', 'b', 'a'),
           ('${IBE_STUDENT_2}', 'Zed Corp', 'a', 'p', 'z@x.test', 'n', 'b', 'a') RETURNING request_id`)).rows.map(r => r.request_id);
  const review = async (uid, req) => (await asUser(uid, `SELECT public.review_company_request('${req}', 'approve', NULL, 14.5, 121.1, 40) AS r`))[0].r;
  same(await review(IBE_COORD, r1), 'ok', 'IBE can register Acme although ICS has one');
  same(await review(ICS_COORD, r2), 'duplicate_company', 'ICS cannot register a second Acme');
  same(await review(ICS_COORD, r3), 'forbidden', 'ICS cannot approve an IBE student request');
  await db.exec('RESET ROLE');
  same((await db.query(`SELECT department AS d FROM public.companies WHERE company_name = 'Acme' AND company_id <> '${D}'`)).rows[0].d, 'IBE', 'approved company takes the student department');
  same((await names(ICS_COORD)).filter(n => n === 'Acme').length, 1, 'ICS still sees only its own Acme');

  await db.exec('RESET ROLE');
  same(Number((await db.query('SELECT public.ojt_security_revision() AS r')).rows[0].r), 47, 'security revision');
  console.log(`company department privacy: ${checks} checks passed`);
}
main().catch(e => { console.error(e); process.exit(1); });
