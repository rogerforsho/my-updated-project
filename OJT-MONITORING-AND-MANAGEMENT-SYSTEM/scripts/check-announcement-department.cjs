// Isolated PostgreSQL check: a department-targeted announcement is read only by that department's students.
// Loads every announcement policy from the migrations, in order, so a later migration cannot reopen the leak unseen.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

async function main() {
  const dir = path.join(__dirname, '..', 'supabase/migrations');
  const statements = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()
    .flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split(';').map(s => s.trim()))
    .filter(s => /^(create|drop) policy (if exists )?\S+ on (public\.)?announcements\b/i.test(s));
  const courseDepartment = fs.readFileSync(path.join(dir, '029_department_and_document_scope.sql'), 'utf8')
    .match(/CREATE OR REPLACE FUNCTION public\.course_department[\s\S]*?\$\$[\s\S]*?\$\$;/)[0];

  const db = new PGlite();
  const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const ICS_STUDENT = id(1), IBE_STUDENT = id(2), NO_COURSE = id(3), ICS_COORD = id(4), SUPERVISOR = id(5), ADMIN = id(6);
  await db.exec(`
    CREATE ROLE authenticated NOLOGIN; CREATE SCHEMA private; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE public.users(user_id uuid PRIMARY KEY, role text);
    CREATE TABLE public.students(user_id uuid, course text);
    CREATE TABLE public.grants(user_id uuid, department text);
    CREATE TABLE public.announcements(announcement_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text,
      target_role text DEFAULT 'All', target_department text DEFAULT 'All', target_program text);
    CREATE FUNCTION public.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.users WHERE user_id = auth.uid() $$;
    CREATE FUNCTION private.get_my_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT role FROM public.users WHERE user_id = auth.uid() $$;
    CREATE FUNCTION public.get_my_department() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
    CREATE FUNCTION private.staff_has_department(d text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$
      SELECT EXISTS (SELECT 1 FROM public.grants WHERE user_id = auth.uid() AND department = upper(trim(d))) $$;
    CREATE FUNCTION private.staff_has_program(p text) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION public.program_key_for_course(c text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT c $$;
    ${courseDepartment}
    GRANT USAGE ON SCHEMA auth, private TO authenticated;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT INSERT ON public.announcements TO authenticated;
    ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
    INSERT INTO public.users VALUES ('${ICS_STUDENT}', 'Student'), ('${IBE_STUDENT}', 'Student'), ('${NO_COURSE}', 'Student'),
      ('${ICS_COORD}', 'Coordinator'), ('${SUPERVISOR}', 'Supervisor'), ('${ADMIN}', 'Admin');
    INSERT INTO public.students VALUES ('${ICS_STUDENT}', 'BSIT'), ('${IBE_STUDENT}', 'BSBA-HRM'), ('${NO_COURSE}', NULL);
    INSERT INTO public.grants VALUES ('${ICS_COORD}', 'ICS');
    -- What createAnnouncement writes for a whole-department Coordinator: target_program stays NULL.
    INSERT INTO public.announcements(title, target_role, target_department) VALUES
      ('Everyone', 'All', 'All'), ('ICS students', 'Student', 'ICS'), ('IBE students', 'Student', 'IBE'), ('IBE all roles', 'All', 'IBE');
  `);
  for (const s of statements) await db.exec(s);

  const titles = async uid => {
    await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated;`);
    const rows = (await db.query('SELECT title FROM public.announcements ORDER BY title')).rows.map(r => r.title);
    await db.exec('RESET ROLE;');
    return rows;
  };
  assert.deepEqual(await titles(ICS_STUDENT), ['Everyone', 'ICS students'], 'an ICS student does not see IBE announcements');
  assert.deepEqual(await titles(IBE_STUDENT), ['Everyone', 'IBE all roles', 'IBE students'], 'an IBE student does not see ICS announcements');
  assert.deepEqual(await titles(NO_COURSE), ['Everyone'], 'a student with no known course sees institution-wide announcements only');
  // Other roles are unchanged by the student boundary.
  assert.deepEqual(await titles(ICS_COORD), ['Everyone', 'ICS students'], 'an ICS Coordinator reads institution-wide and own-department announcements');
  assert.deepEqual(await titles(SUPERVISOR), ['Everyone', 'IBE all roles'], 'Supervisor reads are unchanged');
  assert.deepEqual(await titles(ADMIN), ['Everyone', 'IBE all roles', 'IBE students', 'ICS students'], 'the Super Admin reads all');

  // The Coordinator write rule still binds after it stopped filtering reads.
  await db.exec(`SET test.uid = '${ICS_COORD}'; SET ROLE authenticated;`);
  await assert.rejects(db.exec(`INSERT INTO public.announcements(title, target_department) VALUES ('Sneaky', 'IBE')`), /row-level security/);
  await db.exec(`INSERT INTO public.announcements(title, target_department) VALUES ('Own', 'ICS')`);
  await db.exec('RESET ROLE;');
  console.log('announcement department check passed');
}

main().catch(error => { console.error(error); process.exit(1); });
