// Two demo students (one ICS, one IBE) that are already registered and approved, with no documents yet,
// so the pre-deployment Requirements flow can be walked on the phone from the start.
//
// Dry run:  node --env-file=apps/web/.env.staging.local scripts/seed-staging-demo-students.mjs
// Apply:    node --env-file=apps/web/.env.staging.local scripts/seed-staging-demo-students.mjs --apply
// Remove:   node --env-file=apps/web/.env.staging.local scripts/seed-staging-demo-students.mjs --undo
// Staging has an ICS Coordinator only, so documents from the IBE student have nobody to review them.
import { randomBytes } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { createClient } from '@supabase/supabase-js';

const STAGING_HOST = 'xlkvjuwzcviicerpzdjz.supabase.co';
const PASSWORD = `Demo-${randomBytes(9).toString('base64url')}`; // random per run; printed once, never committed
const DEMO = [
  { email: 'demo.ics@example.com', name: 'Demo Student ICS', number: '23-96001', course: 'BSIT' },
  { email: 'demo.ibe@example.com', name: 'Demo Student IBE', number: '23-96002', course: 'BSBA-HRM' },
];

const apply = process.argv.includes('--apply');
const undo = process.argv.includes('--undo');
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Pass --env-file=apps/web/.env.staging.local.'); process.exit(2); }
const host = new URL(url).hostname;
if (host !== STAGING_HOST && !['127.0.0.1', 'localhost'].includes(host)) {
  console.error(`Refusing to run: ${host} is neither the approved staging project nor a local Supabase.`); process.exit(2);
}
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const ok = (label, { data, error }) => { if (error) throw new Error(`${label}: ${error.message}`); return data; };

function crc32(buf) {
  let crc = 0xffffffff;
  for (const b of buf) { crc ^= b; for (let i = 0; i < 8; i++) crc = (crc & 1) ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1; }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0); body.copy(chunk, 4); chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}
/** A 1x1 PNG standing in for the ID card; no real person's document is uploaded. */
function syntheticPng() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.from([0, 32, 96, 160, 255]))), pngChunk('IEND', Buffer.alloc(0))]);
}

const existing = async (email) => (await db.from('users').select('user_id').eq('email', email).maybeSingle()).data;

if (undo) {
  for (const s of DEMO) {
    const u = await existing(s.email);
    if (!u) { console.log(`${s.email}: not present`); continue; }
    const st = (await db.from('students').select('student_id').eq('user_id', u.user_id).maybeSingle()).data;
    if (st) for (const table of ['reports', 'ojt_final_grades', 'incident_reports', 'company_requests', 'attendance', 'internship_progress']) {
      const { error } = await db.from(table).delete().eq('student_id', st.student_id);
      if (error) console.error(`  cleanup warning (${table}): ${error.message}`);
    }
    const { error } = await db.auth.admin.deleteUser(u.user_id);
    console.log(error ? `${s.email}: ${error.message}` : `${s.email}: removed`);
  }
  process.exit(0);
}

const taken = [];
for (const s of DEMO) if (await existing(s.email)) taken.push(s.email);
if (taken.length) { console.error(`Already present, nothing changed: ${taken.join(', ')}. Run --undo first.`); process.exit(1); }
if (!apply) { console.log(`Dry run on ${host}. Would create:`); DEMO.forEach((s) => console.log(`  ${s.email}  ${s.course}  ${s.number}`)); console.log('Add --apply to create them.'); process.exit(0); }

const card = syntheticPng();
for (const s of DEMO) {
  const stamp = `${String(Math.floor(Math.random() * 1e12)).padStart(12, '0')}_${Math.random().toString(16).slice(2).padEnd(24, '0').slice(0, 24)}`;
  const front = `id-cards/${stamp}_front.png`; const back = `id-cards/${stamp}_back.png`;
  // The signup guard reads these paths from the metadata, so the objects must exist before the account does.
  for (const path of [front, back]) ok(`ID card ${s.email}`, await db.storage.from('private-documents').upload(path, card, { contentType: 'image/png' }));
  const { data, error } = await db.auth.admin.createUser({
    email: s.email, password: PASSWORD, email_confirm: true,
    user_metadata: { full_name: s.name, course: s.course, year_level: 4, student_number: s.number, id_card_path: front, id_card_front_path: front, id_card_back_path: back },
  });
  if (error) throw new Error(`Create ${s.email}: ${error.message}`);
  const id = data.user.id;
  ok('Set role', await db.auth.admin.updateUserById(id, { app_metadata: { ...data.user.app_metadata, role: 'Student' } }));
  // A Coordinator-approved registration: active, and not forced through a password change.
  ok('Activate', await db.from('users').update({ role: 'Student', account_status: 'active', must_change_password: false }).eq('user_id', id));
  const st = ok('Find student', await db.from('students').select('student_id').eq('user_id', id).single());
  ok('Complete profile', await db.from('students').update({
    student_number: s.number, course: s.course, year_level: 4, status: 'active',
    id_card_path: front, id_card_front_path: front, id_card_back_path: back,
  }).eq('student_id', st.student_id));
  console.log(`created ${s.email}`);
}
console.log(`Sign in with the password ${PASSWORD}. Remove with --undo.`);
