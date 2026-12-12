// Two ICS demo students in CDM-OJT Staging: one with all four requirements approved (and an Advisor linked,
// placement still to do), one registered with no documents. Needs seed-staging-demo-staff.mjs first.
// Dry run: node --env-file=apps/web/.env.staging.local scripts/seed-staging-demo-requirements.mjs
// Apply:   ... --apply     Remove: ... --undo
import { deflateSync } from 'node:zlib';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const STAGING_HOST = 'xlkvjuwzcviicerpzdjz.supabase.co';
const PASSWORD = `Demo-${randomBytes(9).toString('base64url')}`; // random per run; printed once, never committed
const COORD = 'dillera@cdm-staging.example.com';
const ADVISOR = 'bautro@cdm-staging.example.com';
const TYPES = ['OJT Resume', 'OJT Placement Form', 'Endorsement Letter', 'Parent/Guardian Consent Waiver'];
const STUDENTS = [
  { email: 'student.done@cdm-staging.example.com', name: 'Demo Student Requirements Complete', number: '23-97001', done: true },
  { email: 'student.new@cdm-staging.example.com', name: 'Demo Student New', number: '23-97002', done: false },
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

if (undo) {
  for (const s of STUDENTS) {
    const u = await find(s.email);
    if (!u) { console.log(`${s.email}: not present`); continue; }
    const st = (await db.from('students').select('student_id,id_card_front_path,id_card_back_path').eq('user_id', u.user_id).maybeSingle()).data;
    let paths = [];
    if (st) {
      paths = [st.id_card_front_path, st.id_card_back_path, ...((await db.from('reports').select('file_path').eq('student_id', st.student_id)).data ?? []).map((r) => r.file_path)];
      for (const t of ['reports', 'advisor_students', 'student_resume_details']) await db.from(t).delete().eq('student_id', st.student_id);
    }
    ok(`Delete ${s.email}`, await db.auth.admin.deleteUser(u.user_id));
    await db.storage.from('private-documents').remove(paths.filter(Boolean));
    console.log(`removed ${s.email}`);
  }
  process.exit(0);
}

const coord = await find(COORD); const advisor = await find(ADVISOR);
if (!apply) { console.log(`Staging ${host}. Coordinator ${coord ? 'found' : 'MISSING (run seed-staging-demo-staff first)'}.`); STUDENTS.forEach((s) => console.log(`  ${s.email}  ${s.name}  ${s.done ? '4 approved + advisor' : 'no documents'}`)); process.exit(0); }
if (!coord || !advisor) { console.error('Run seed-staging-demo-staff.mjs --apply first.'); process.exit(1); }
for (const s of STUDENTS) if (await find(s.email)) { console.error(`${s.email} already exists. Run --undo first.`); process.exit(1); }

function crc32(buf) { let c = 0xffffffff; for (const b of buf) { c ^= b; for (let i = 0; i < 8; i++) c = (c & 1) ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const body = Buffer.concat([Buffer.from(type, 'ascii'), data]); const o = Buffer.alloc(body.length + 8); o.writeUInt32BE(data.length, 0); body.copy(o, 4); o.writeUInt32BE(crc32(body), body.length + 4); return o; }
const h = Buffer.alloc(13); h.writeUInt32BE(1, 0); h.writeUInt32BE(1, 4); h[8] = 8; h[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', h), chunk('IDAT', deflateSync(Buffer.from([0, 32, 96, 160, 255]))), chunk('IEND', Buffer.alloc(0))]);
function pdf(lines) {
  const esc = (t) => t.replace(/[\\()]/g, (c) => `\\${c}`);
  const content = lines.map((l, i) => `BT /F1 ${i ? 11 : 15} Tf 60 ${780 - i * 24} Td (${esc(l)}) Tj ET`).join('\n');
  const o = [];
  o[1] = '<< /Type /Catalog /Pages 2 0 R >>'; o[2] = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  o[3] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>';
  o[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  o[5] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  let body = '%PDF-1.4\n'; const off = [];
  for (let id = 1; id < o.length; id++) { off[id] = body.length; body += `${id} 0 obj\n${o[id]}\nendobj\n`; }
  const xref = body.length;
  body += `xref\n0 ${o.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < o.length; id++) body += `${String(off[id]).padStart(10, '0')} 00000 n \n`;
  return Buffer.from(`${body}trailer\n<< /Size ${o.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`, 'latin1');
}

for (const s of STUDENTS) {
  const id = `${String(randomBytes(6).readUIntBE(0, 6) % 1_000_000_000_000).padStart(12, '0')}_${randomBytes(12).toString('hex')}`;
  const front = `id-cards/${id}_front.png`, back = `id-cards/${id}_back.png`;
  for (const p of [front, back]) ok(`ID card ${p}`, await db.storage.from('private-documents').upload(p, png, { contentType: 'image/png' }));
  const { user } = ok(`Create ${s.email}`, await db.auth.admin.createUser({
    email: s.email, password: PASSWORD, email_confirm: true,
    user_metadata: { full_name: s.name, course: 'BSIT', year_level: 4, student_number: s.number, id_card_path: front, id_card_front_path: front, id_card_back_path: back },
  }));
  ok('Set role', await db.auth.admin.updateUserById(user.id, { app_metadata: { ...user.app_metadata, role: 'Student' } }));
  ok('Activate', await db.from('users').update({ role: 'Student', account_status: 'active', must_change_password: false }).eq('user_id', user.id));
  const st = ok('Find student', await db.from('students').select('student_id').eq('user_id', user.id).single());
  ok('Complete profile', await db.from('students').update({
    student_number: s.number, course: 'BSIT', year_level: 4, status: 'active', id_card_path: front, id_card_front_path: front, id_card_back_path: back,
  }).eq('student_id', st.student_id));
  if (s.done) {
    ok('Resume details', await db.from('student_resume_details').insert({
      student_id: st.student_id, mobile_number: '09171234567', address: 'Rodriguez, Rizal',
      education: [{ level: 'College', school: 'Colegio de Montalban', address: 'Rodriguez, Rizal', year_graduated: '2027' }],
      skills: 'Web development, databases', certifications: '',
    }));
    const base = Date.now() - 4 * 86400e3;
    for (const [i, type] of TYPES.entries()) {
      const p = `${user.id}/reports/${randomUUID()}.pdf`;
      ok(`Upload ${type}`, await db.storage.from('private-documents').upload(p, pdf([type, s.name, 'Synthetic demo document.']), { contentType: 'application/pdf' }));
      const at = new Date(base + i * 86400e3).toISOString();
      ok(`Insert ${type}`, await db.from('reports').insert({
        student_id: st.student_id, report_type: type, file_path: p, status: 'approved', submission_date: at, remarks: 'Approved.',
        ...(type === 'OJT Placement Form' ? { details: { company_name: 'TSMC', address: 'Rodriguez, Rizal', position: 'Intern', supervisor_name: 'Demo Supervisor', supervisor_email: 'sv-supervisor@cdm-staging.example.com', supervisor_number: '09170000000' } } : {}),
      }));
    }
    ok('Link advisor', await db.from('advisor_students').insert({ student_id: st.student_id, advisor_user_id: advisor.user_id, assigned_by: coord.user_id }));
  }
  console.log(`created ${s.email}`);
}
console.log(`Password for both: ${PASSWORD}`);
