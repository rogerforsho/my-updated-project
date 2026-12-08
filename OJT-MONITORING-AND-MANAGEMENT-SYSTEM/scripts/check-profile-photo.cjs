// Isolated PostgreSQL check: the profile-photos bucket is private, a user reads only their own folder,
// direct client writes are refused (uploads go through the server token), and avatar_upload is an allowed rate-limit action.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261206000200_student_profile_photo.sql'), 'utf8');
const A = '00000000-0000-4000-8000-0000000000a1';
const B = '00000000-0000-4000-8000-0000000000b2';
const HASH = 'a'.repeat(64);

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
    -- Stand-ins for the older permissive policies, so the restrictive boundary is what is being tested.
    CREATE POLICY any_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (true);
    CREATE POLICY any_update ON storage.objects FOR UPDATE TO authenticated USING (true);
    CREATE TABLE public.auth_rate_limits (action text, subject_hash text, window_start timestamptz, attempts integer, UNIQUE (action, subject_hash, window_start));
    CREATE TABLE public.audit_logs (actor_user_id uuid, action text, entity_type text, details jsonb);
  `);
  await db.exec(sql);
  await db.exec(`INSERT INTO storage.objects VALUES ('profile-photos', '${A}/avatar.jpg'), ('profile-photos', '${B}/avatar.jpg')`);

  const bucket = (await db.query(`SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'profile-photos'`)).rows[0];
  assert.equal(bucket.public, false, 'bucket is private');
  assert.deepEqual(bucket.allowed_mime_types, ['image/jpeg']);

  const asUser = async (uid, fn) => {
    await db.exec(`SET test.uid = '${uid}'; SET ROLE authenticated`);
    try { return await fn(); } finally { await db.exec('RESET ROLE'); }
  };

  const seen = await asUser(A, async () => (await db.query(`SELECT name FROM storage.objects WHERE bucket_id = 'profile-photos'`)).rows.map(r => r.name));
  assert.deepEqual(seen, [`${A}/avatar.jpg`], 'a user sees only their own photo');

  await asUser(A, async () => {
    await assert.rejects(db.exec(`INSERT INTO storage.objects VALUES ('profile-photos', '${A}/avatar.jpg')`), /row-level security/);
    await db.exec(`UPDATE storage.objects SET name = name WHERE bucket_id = 'profile-photos'`); // no visible row, so nothing changes
    await db.exec(`INSERT INTO storage.objects VALUES ('private-documents', '${A}/x.pdf')`); // other buckets are unaffected
  });

  assert.equal((await db.query(`SELECT public.claim_auth_rate_limit('avatar_upload', '${HASH}', 5, 3600) AS ok`)).rows[0].ok, true);
  await assert.rejects(db.query(`SELECT public.claim_auth_rate_limit('not_an_action', '${HASH}', 5, 3600)`), /Invalid rate limit parameters/);

  console.log('Profile photo storage checks passed.');
}

main().catch(error => { console.error(error); process.exit(1); });
