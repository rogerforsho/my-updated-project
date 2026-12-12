// Demo ICS Coordinator + 7 ICS Advisors in CDM-OJT Staging. All share one demo password.
// Dry run: node --env-file=apps/web/.env.staging.local scripts/seed-staging-demo-staff.mjs
// Apply:   ... --apply     Remove: ... --undo
import { deflateSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const STAGING_HOST = 'xlkvjuwzcviicerpzdjz.supabase.co';
const PASSWORD = `Demo-${randomBytes(9).toString('base64url')}`; // random per run; printed once, never committed
const D = '@cdm-staging.example.com';
const STAFF = [
  { email: `dillera${D}`, name: 'Assoc. Prof. Jonathan Dillera', role: 'Coordinator' },
  ...[['bautro', 'Sir Erwin Bautro'], ['flores', 'Mam Gretchen Flores'], ['pascual', 'Sir Jonathan Pascual'],
    ['brao', 'Mam Rizza Mae Brao-Yruma'], ['lamadora', 'Mam Cherilyn Lamadora'], ['mades', 'Sir Michael Mades'],
    ['fatimah', 'Mam Anndrea Fatimah']].map(([s, name]) => ({ email: `${s}${D}`, name, role: 'Advisor' })),
];

const apply = process.argv.includes('--apply');
const undo = process.argv.includes('--undo');
const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. Pass --env-file=apps/web/.env.staging.local.'); process.exit(2); }
const host = new URL(url).hostname;
if (host !== STAGING_HOST && !['127.0.0.1', 'localhost'].includes(host)) { console.error(`Refusing to run: ${host} is not staging or local.`); process.exit(2); }
const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const ok = (label, { data, error }) => { if (error) throw new Error(`${label}: ${error.message}`); return data; };
const find = async (email) => (await db.from('users').select('user_id').eq('email', email).maybeSingle()).data;

if (!apply && !undo) { console.log(`Staging ${host}. Would create:`); STAFF.forEach((s) => console.log(`  ${s.role.padEnd(11)} ${s.email}  ${s.name}`)); process.exit(0); }

if (undo) {
  for (const s of STAFF) {
    const u = await find(s.email);
    if (u) { ok(`Delete ${s.email}`, await db.auth.admin.deleteUser(u.user_id)); console.log(`removed ${s.email}`); }
  }
  process.exit(0);
}

// 1x1 PNG; the Auth guard wants ID-card paths even for staff, removed afterwards.
function crc32(buf) { let c = 0xffffffff; for (const b of buf) { c ^= b; for (let i = 0; i < 8; i++) c = (c & 1) ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const body = Buffer.concat([Buffer.from(type, 'ascii'), data]); const o = Buffer.alloc(body.length + 8); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(crc32(body), body.length + 4); return o; }
const h = Buffer.alloc(13); h.writeUInt32BE(1, 0); h.writeUInt32BE(1, 4); h[8] = 8; h[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(Buffer.from([0, 32, 96, 160, 255]))), chunk('IEND', Buffer.alloc(0))]);

const taken = [];
for (const s of STAFF) if (await find(s.email)) taken.push(s.email);
if (taken.length) { console.error(`Already exist, nothing changed: ${taken.join(', ')}`); process.exit(1); }

const admin = (await db.from('users').select('user_id').eq('role', 'Admin').limit(1).maybeSingle()).data;
for (const s of STAFF) {
  const id = `${String(randomBytes(6).readUIntBE(0, 6) % 1_000_000_000_000).padStart(12, '0')}_${randomBytes(12).toString('hex')}`;
  const front = `id-cards/${id}_front.png`, back = `id-cards/${id}_back.png`;
  for (const p of [front, back]) ok(`Upload ${p}`, await db.storage.from('private-documents').upload(p, png, { contentType: 'image/png', upsert: true }));
  const { user } = ok(`Create ${s.email}`, await db.auth.admin.createUser({
    email: s.email, password: PASSWORD, email_confirm: true,
    user_metadata: { full_name: s.name, course: 'BSIT', year_level: 4, id_card_path: front, id_card_front_path: front, id_card_back_path: back },
  }));
  ok('Set role', await db.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, role: s.role } }));
  ok('Activate', await db.from('users').update({ role: s.role, account_status: 'active' }).eq('user_id', user.id));
  ok('Drop temp student row', await db.from('students').delete().eq('user_id', user.id));
  await db.storage.from('private-documents').remove([front, back]);
  if (s.role === 'Coordinator') {
    ok('Coordinator profile', await db.from('coordinators').insert({ user_id: user.id, department: 'ICS' }));
    ok('Coordinator grants', await db.from('staff_capability_grants').insert(
      ['academic_workflows', 'department_reports', 'department_announcements'].map((capability) => ({ user_id: user.id, capability, department_scope: 'ICS' }))));
  } else {
    ok('Advisor profile', await db.from('advisors').insert({ user_id: user.id, department: 'ICS', created_by: admin?.user_id ?? null }));
  }
  console.log(`created ${s.role} ${s.email}`);
}
console.log(`Password for all: ${PASSWORD}`);
