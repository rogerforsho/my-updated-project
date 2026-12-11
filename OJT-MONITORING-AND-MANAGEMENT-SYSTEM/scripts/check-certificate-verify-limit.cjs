// Isolated PostgreSQL check: 'certificate_verify' is an allowed rate-limit action and the budget is enforced.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261211000100_certificate_verify_rate_limit.sql'), 'utf8');
const HASH = 'b'.repeat(64);

async function main() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE TABLE public.auth_rate_limits (action text, subject_hash text, window_start timestamptz, attempts integer, UNIQUE (action, subject_hash, window_start));
    CREATE TABLE public.audit_logs (actor_user_id uuid, action text, entity_type text, details jsonb);
  `);
  await db.exec(sql);
  const claim = async (action = 'certificate_verify') => (await db.query(`SELECT public.claim_auth_rate_limit('${action}', '${HASH}', 3, 3600) AS ok`)).rows[0].ok;
  assert.deepEqual([await claim(), await claim(), await claim(), await claim()], [true, true, true, false], 'the fourth lookup in the window is refused');
  assert.equal(await claim('login'), true, 'older actions still work');
  await assert.rejects(claim('not_an_action'), /Invalid rate limit parameters/);
  console.log('Certificate verification rate limit checks passed.');
}

main().catch(error => { console.error(error); process.exit(1); });
