// Isolated PostgreSQL check for ADR 0012: resume details are readable by the student and the
// department's Coordinator only and written by the service role only; reports.details is a small
// JSON object. Running the migration twice must be safe.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const migration = fs.readFileSync(path.join(__dirname, '..', 'supabase/migrations/20261205000100_four_step_requirements.sql'), 'utf8');
  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE SCHEMA private;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text, account_status text);
    CREATE TABLE public.students(student_id uuid PRIMARY KEY, user_id uuid, course text);
    CREATE TABLE public.reports(report_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid, report_type text, status text);
    CREATE TABLE public.staff_capability_grants(user_id uuid, capability text, department_scope text, revoked_at timestamptz);
    CREATE FUNCTION public.course_department(text) RETURNS text LANGUAGE sql IMMUTABLE AS
      $$ SELECT CASE WHEN upper($1) LIKE '%BSIT%' THEN 'ICS' ELSE 'IBE' END $$;
    CREATE FUNCTION private.get_my_role() RETURNS text LANGUAGE sql SECURITY DEFINER STABLE
      SET search_path=public SET row_security=off AS
      $$ SELECT role FROM public.users WHERE user_id=auth.uid() AND account_status='active' $$;
    CREATE FUNCTION private.get_my_student_id() RETURNS uuid LANGUAGE sql SECURITY DEFINER STABLE
      SET search_path=public SET row_security=off AS
      $$ SELECT student_id FROM public.students WHERE user_id=auth.uid() $$;
    CREATE FUNCTION private.staff_has_student(uuid) RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE
      SET search_path=public SET row_security=off AS $$
        SELECT EXISTS(SELECT 1 FROM public.students s
          JOIN public.staff_capability_grants g ON g.department_scope=public.course_department(s.course)
          WHERE s.student_id=$1 AND g.user_id=auth.uid() AND g.capability='academic_workflows' AND g.revoked_at IS NULL)
      $$;
    GRANT USAGE ON SCHEMA auth, private TO authenticated, service_role;
    GRANT ALL ON public.reports TO service_role;
    GRANT EXECUTE ON FUNCTION auth.uid(), private.get_my_role(), private.get_my_student_id(), private.staff_has_student(uuid) TO authenticated;
    GRANT SELECT ON public.users, public.students TO authenticated;
    INSERT INTO public.users VALUES
      ('${id(1)}','Student','active'),('${id(2)}','Student','active'),
      ('${id(3)}','Coordinator','active'),('${id(4)}','Coordinator','active'),('${id(5)}','Supervisor','active');
    INSERT INTO public.students VALUES ('${id(11)}','${id(1)}','BSIT'),('${id(12)}','${id(2)}','BSBA');
    INSERT INTO public.staff_capability_grants VALUES
      ('${id(3)}','academic_workflows','ICS',NULL),('${id(4)}','academic_workflows','IBE',NULL);
    INSERT INTO public.reports(student_id, report_type, status) VALUES ('${id(11)}', 'OJT Resume', 'approved');
  `);
  await db.exec(migration);
  await db.exec(migration); // re-running must be safe

  // Existing report rows are untouched and gain a null details column.
  assert.equal((await db.query('SELECT details FROM public.reports')).rows[0].details, null);

  const education = JSON.stringify([{ level: 'Senior High School', school: 'Montalban NHS', address: 'Rodriguez, Rizal', year_graduated: '2022' }]);
  const insert = (student, extra = {}) => {
    const v = { mobile: '+63 917 123 4567', address: '12 Rizal St, Rodriguez, Rizal', education, skills: 'React, SQL', certs: 'AWS Cloud Practitioner', ...extra };
    return `INSERT INTO public.student_resume_details(student_id,mobile_number,address,education,skills,certifications)
      VALUES ('${student}','${v.mobile}','${v.address}','${v.education}','${v.skills}','${v.certs}')`;
  };

  await db.exec('SET ROLE service_role');
  await db.query(insert(id(11)));
  await db.query(insert(id(12)));
  await assert.rejects(() => db.query(insert(id(11))), /duplicate key/, 'one resume record per student');
  await assert.rejects(() => db.query(insert(id(11), { mobile: 'call me' })), /check constraint|duplicate key/, 'mobile number format');
  await db.exec('DELETE FROM public.student_resume_details');
  await assert.rejects(() => db.query(insert(id(11), { mobile: 'call me' })), /check constraint/, 'mobile number format');
  await assert.rejects(() => db.query(insert(id(11), { address: '   ' })), /check constraint/, 'address is required');
  await assert.rejects(() => db.query(insert(id(11), { education: '{"a":1}' })), /check constraint/, 'education must be an array');
  await assert.rejects(() => db.query(insert(id(11), { skills: 'x'.repeat(1501) })), /check constraint/, 'skills are capped');
  await db.query(insert(id(11)));
  await db.query(insert(id(12)));

  await db.query(`UPDATE public.reports SET details = '{"company_name":"Acme"}'`);
  await assert.rejects(() => db.query(`UPDATE public.reports SET details = '[1]'`), /check constraint/, 'details must be an object');
  await assert.rejects(() => db.query(`UPDATE public.reports SET details = jsonb_build_object('x', repeat('y', 2100))`), /check constraint/, 'details are capped');
  await db.exec('RESET ROLE');

  const visible = async user => {
    await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub='${user}'`);
    const n = (await db.query('SELECT count(*)::int AS n FROM public.student_resume_details')).rows[0].n;
    await db.exec('RESET ROLE');
    return n;
  };
  assert.equal(await visible(id(1)), 1, 'student sees only their own resume details');
  assert.equal(await visible(id(2)), 1, 'the other student sees only theirs');
  assert.equal(await visible(id(3)), 1, 'ICS Coordinator sees the BSIT student only');
  assert.equal(await visible(id(4)), 1, 'IBE Coordinator sees the BSBA student only');
  assert.equal(await visible(id(5)), 0, 'Supervisor sees none');

  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub='${id(1)}'`);
  await assert.rejects(() => db.query(insert(id(11))), /permission denied/, 'clients cannot insert');
  await assert.rejects(() => db.query(`UPDATE public.student_resume_details SET skills='x'`), /permission denied/, 'clients cannot edit');
  await assert.rejects(() => db.query(`DELETE FROM public.student_resume_details`), /permission denied/, 'clients cannot delete');
  await db.exec('RESET ROLE');

  await db.close();
  console.log('PASS: resume details are readable by the student and department Coordinator only, written by the service role only; reports.details is a bounded JSON object.');
}

main().catch(error => { console.error(error); process.exit(1); });
