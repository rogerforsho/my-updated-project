// Isolated PostgreSQL check (ADR 0016): a Profile Photo is readable by its owner and by linked people only.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', file), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const COORD = id(1), SUP = id(2), SUP2 = id(3), ADV = id(4), ADV2 = id(5), ST_ICS = id(6), ST_ICS2 = id(7), ST_IBE = id(8), COORD_IBE = id(9), ADMIN = id(10), COORD_PROG = id(11), SUP_OLD = id(12);

async function main() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    GRANT ALL ON SCHEMA public TO anon, authenticated, service_role;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA auth, storage TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS
      $$ SELECT (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (bucket_id text, name text);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE ON storage.objects TO authenticated;
    CREATE TABLE public.auth_rate_limits (action text, subject_hash text, window_start timestamptz, attempts integer, UNIQUE (action, subject_hash, window_start));
    CREATE TABLE public.audit_logs (actor_user_id uuid, action text, entity_type text, details jsonb);
    CREATE FUNCTION public.course_department(c text) RETURNS text LANGUAGE sql AS
      $$ SELECT CASE WHEN c IN ('BSIT', 'BS-CPE') THEN 'ICS' WHEN c IN ('BSBA-HRM', 'BSENTREP') THEN 'IBE' END $$;
    CREATE FUNCTION public.program_key_for_course(c text) RETURNS text LANGUAGE sql AS $$ SELECT c $$;
    CREATE TABLE public.users (user_id uuid PRIMARY KEY, full_name text, role text, account_status text);
    CREATE TABLE public.coordinators (user_id uuid PRIMARY KEY, department text);
    CREATE TABLE public.supervisors (supervisor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
    CREATE TABLE public.students (student_id uuid PRIMARY KEY, user_id uuid, course text);
    CREATE TABLE public.student_assignments (student_id uuid, supervisor_id uuid, assignment_status text);
    CREATE TABLE public.staff_capability_grants (user_id uuid, capability text, department_scope text, program_scope text[], revoked_at timestamptz);
    CREATE TABLE public.advisor_students (student_id uuid, advisor_user_id uuid, ended_at timestamptz);
    CREATE TABLE public.notifications (notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      sender_user_id uuid, receiver_user_id uuid, message text, status text NOT NULL DEFAULT 'unread');
  `);
  await db.exec(read('035_coordinator_supervisor_chat.sql'));
  // The latest pair rule and group membership, taken verbatim from the real migrations.
  for (const [file, name] of [['20261123000100_coordinator_program_scope.sql', 'chat_pair_is_eligible'], ['20261118000400_group_chat_and_documents.sql', 'group_chat_has_member']]) {
    const text = read(file);
    const start = text.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
    assert.ok(start >= 0, name);
    await db.exec(text.slice(start, text.indexOf('$$;', text.indexOf('AS $$', start)) + 3));
  }
  await db.exec(read('20261206000200_student_profile_photo.sql'));
  await db.exec(read('20261208000200_profile_photo_visibility.sql'));

  await db.exec(`
    INSERT INTO public.users VALUES
      ('${COORD}', 'Coord ICS', 'Coordinator', 'active'), ('${SUP}', 'Sup', 'Supervisor', 'active'), ('${SUP2}', 'Sup Two', 'Supervisor', 'active'),
      ('${ADV}', 'Adv', 'Advisor', 'active'), ('${ADV2}', 'Adv Two', 'Advisor', 'active'),
      ('${ST_ICS}', 'Student A', 'Student', 'active'), ('${ST_ICS2}', 'Student B', 'Student', 'active'), ('${ST_IBE}', 'Student C', 'Student', 'active'),
      ('${COORD_IBE}', 'Coord IBE', 'Coordinator', 'active'), ('${ADMIN}', 'Admin', 'Admin', 'active'),
      ('${COORD_PROG}', 'Coord CPE only', 'Coordinator', 'active'), ('${SUP_OLD}', 'Sup old', 'Supervisor', 'active');
    INSERT INTO public.coordinators VALUES ('${COORD}', 'ICS'), ('${COORD_IBE}', 'IBE'), ('${COORD_PROG}', 'ICS');
    INSERT INTO public.staff_capability_grants VALUES
      ('${COORD}', 'academic_workflows', 'ICS', NULL, NULL), ('${COORD_IBE}', 'academic_workflows', 'IBE', NULL, NULL),
      ('${COORD_PROG}', 'academic_workflows', 'ICS', ARRAY['BS-CPE'], NULL);
    INSERT INTO public.supervisors(supervisor_id, user_id) VALUES (${"'" + id(101)}', '${SUP}'), ('${id(102)}', '${SUP2}'), ('${id(103)}', '${SUP_OLD}');
    INSERT INTO public.students VALUES ('${ST_ICS}', '${ST_ICS}', 'BSIT'), ('${ST_ICS2}', '${ST_ICS2}', 'BSIT'), ('${ST_IBE}', '${ST_IBE}', 'BSENTREP');
    INSERT INTO public.student_assignments VALUES ('${ST_ICS}', '${id(101)}', 'active'), ('${ST_ICS2}', '${id(103)}', 'completed');
    INSERT INTO public.advisor_students VALUES ('${ST_ICS}', '${ADV}', NULL), ('${ST_ICS2}', '${ADV2}', now());
  `);

  const visible = async (viewer, owner) => {
    await db.exec(`SET test.uid = '${viewer}'`);
    return (await db.query(`SELECT public.profile_photo_visible_to('${owner}', '${viewer}') AS ok`)).rows[0].ok;
  };
  const expect = async (viewer, owner, want, why) => assert.equal(await visible(viewer, owner), want, why);

  await expect(COORD, COORD, true, 'own photo');
  await expect(COORD, SUP, true, 'eligible pair, coordinator sees supervisor');
  await expect(SUP, COORD, true, 'eligible pair, supervisor sees coordinator');
  await expect(COORD_IBE, SUP, false, 'a coordinator outside the supervisor students department');
  await expect(COORD_PROG, SUP, false, 'a program-only coordinator whose programs do not cover the supervisor students');
  await expect(SUP2, COORD, false, 'a supervisor with no placement is not linked');
  await expect(ADV, ST_ICS, true, 'advisor sees advisee'); await expect(ST_ICS, ADV, true, 'advisee sees advisor');
  await expect(ADV2, ST_ICS2, false, 'ended advisor link');
  await expect(ADV, ST_ICS2, false, 'advisor and a student who is not their advisee');
  await expect(SUP, ST_ICS, true, 'supervisor sees placed student'); await expect(ST_ICS, SUP, true, 'student sees their supervisor');
  await expect(SUP_OLD, ST_ICS2, false, 'finished placement');
  await expect(COORD, ST_ICS, true, 'coordinator sees student in their department'); await expect(ST_ICS, COORD, true, 'student sees coordinator');
  await expect(COORD, ST_IBE, false, 'coordinator outside the department'); await expect(COORD_PROG, ST_ICS, true, 'a program-only coordinator still shares the department group chat with every student of it');
  await expect(ST_ICS, ST_ICS2, true, 'same department group chat'); await expect(ST_ICS, ST_IBE, false, 'different department');
  await expect(ST_ICS, SUP2, false, 'student and an unrelated supervisor'); await expect(ADMIN, ST_ICS, false, 'admin has no link');
  await expect(ADV, SUP, false, 'advisor and supervisor are not linked until their chat exists');

  await db.exec(`INSERT INTO public.chat_conversations(coordinator_user_id, supervisor_user_id) VALUES ('${COORD_IBE}', '${SUP2}')`);
  await expect(COORD_IBE, SUP2, true, 'a Conversation kept as read-only history still shows the photo');

  // The function only answers for the signed-in caller.
  await db.exec(`SET test.uid = '${COORD}'`);
  assert.equal((await db.query(`SELECT public.profile_photo_visible_to('${SUP}', '${SUP2}') AS ok`)).rows[0].ok, false, 'cannot probe another pair');

  // Storage policy end to end.
  await db.exec(`INSERT INTO storage.objects VALUES ('profile-photos', '${SUP}/avatar.jpg'), ('profile-photos', '${ST_IBE}/avatar.jpg'), ('profile-photos', 'not-a-uuid/avatar.jpg'), ('private-documents', '${SUP}/x.pdf')`);
  const names = async uid => {
    await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated`);
    try { return (await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'profile-photos' ORDER BY name`)).rows.map(r => r.name); }
    finally { await db.exec('RESET ROLE'); }
  };
  assert.deepEqual(await names(COORD), [`${SUP}/avatar.jpg`], 'coordinator reads the linked supervisor and nothing else');
  assert.deepEqual(await names(SUP), [`${SUP}/avatar.jpg`], 'own photo only');
  assert.deepEqual(await names(ST_ICS), [`${SUP}/avatar.jpg`], 'student reads their supervisor, not other-department students');
  assert.deepEqual(await names(ADMIN), [], 'admin reads none');

  console.log('Profile photo visibility checks passed.');
}

main().catch(error => { console.error(error); process.exit(1); });
