// Isolated PostgreSQL check (ADR 0014): Video Calls exist only between an Eligible OJT Coordinator-Supervisor
// Pair; Students, Advisors, Admins and outsiders are refused; windows, one-open-call and reminders hold.
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', file), 'utf8');

const C1 = '00000000-0000-4000-8000-0000000000c1';
const S1 = '00000000-0000-4000-8000-0000000000a1';
const S2 = '00000000-0000-4000-8000-0000000000a2';
const OUTSIDER = '00000000-0000-4000-8000-0000000000d1';
const STUDENT = '00000000-0000-4000-8000-000000000101';
const ADVISOR = '00000000-0000-4000-8000-0000000000e1';
const ADMIN = '00000000-0000-4000-8000-0000000000f1';

async function main() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    GRANT ALL ON SCHEMA public TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE FUNCTION public.course_department(c text) RETURNS text LANGUAGE sql AS
      $$ SELECT CASE WHEN c IN ('BSIT', 'BS-CPE') THEN 'ICS' WHEN c IN ('BSBA-HRM', 'BSENTREP') THEN 'IBE' END $$;
    CREATE TABLE public.users (user_id uuid PRIMARY KEY, full_name text, role text, account_status text);
    CREATE TABLE public.coordinators (user_id uuid PRIMARY KEY, department text);
    CREATE TABLE public.supervisors (supervisor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
    CREATE TABLE public.students (student_id uuid PRIMARY KEY, user_id uuid, student_number text, course text);
    CREATE TABLE public.student_assignments (student_id uuid, supervisor_id uuid, assignment_status text);
    CREATE TABLE public.staff_capability_grants (user_id uuid, capability text, department_scope text, revoked_at timestamptz);
    CREATE TABLE public.notifications (notification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      sender_user_id uuid, receiver_user_id uuid, message text, status text NOT NULL DEFAULT 'unread');
  `);
  await db.exec(read('035_coordinator_supervisor_chat.sql'));
  // Latest eligibility rule (department grants), as in the chat attachment check.
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.chat_pair_is_eligible(p_coordinator_user_id uuid, p_supervisor_user_id uuid)
    RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public SET row_security = off AS $$
      SELECT EXISTS (
        SELECT 1 FROM public.users cu
        JOIN public.coordinators c ON c.user_id = cu.user_id
        JOIN public.staff_capability_grants g ON g.user_id = cu.user_id AND g.capability = 'academic_workflows' AND g.revoked_at IS NULL
        JOIN public.users su ON su.user_id = p_supervisor_user_id
        JOIN public.supervisors sp ON sp.user_id = su.user_id
        JOIN public.student_assignments sa ON sa.supervisor_id = sp.supervisor_id AND sa.assignment_status = 'active'
        JOIN public.students s ON s.student_id = sa.student_id
        WHERE cu.user_id = p_coordinator_user_id AND cu.role = 'Coordinator' AND cu.account_status = 'active'
          AND su.role = 'Supervisor' AND su.account_status = 'active'
          AND g.department_scope = public.course_department(s.course));
    $$;
  `);
  await db.exec(read('20261208000100_coordinator_supervisor_video_calls.sql'));
  await db.exec(`
    INSERT INTO public.users VALUES
      ('${C1}', 'Coord One', 'Coordinator', 'active'), ('${S1}', 'Super One', 'Supervisor', 'active'),
      ('${S2}', 'Super Two', 'Supervisor', 'active'), ('${OUTSIDER}', 'Outsider', 'Supervisor', 'active'),
      ('${STUDENT}', 'Ana Cruz', 'Student', 'active'), ('${ADVISOR}', 'Adv One', 'Advisor', 'active'),
      ('${ADMIN}', 'Admin One', 'Admin', 'active');
    INSERT INTO public.coordinators VALUES ('${C1}', 'ICS');
    INSERT INTO public.staff_capability_grants VALUES ('${C1}', 'academic_workflows', 'ICS', NULL);
    INSERT INTO public.supervisors(supervisor_id, user_id) VALUES
      ('00000000-0000-4000-8000-0000000000b1', '${S1}'), ('00000000-0000-4000-8000-0000000000b2', '${S2}'),
      ('00000000-0000-4000-8000-0000000000b3', '${OUTSIDER}');
    INSERT INTO public.students VALUES ('${STUDENT}', '${STUDENT}', '2021-0001', 'BSIT');
    INSERT INTO public.student_assignments VALUES ('${STUDENT}', '00000000-0000-4000-8000-0000000000b1', 'active');
  `);

  const as = async (uid, sql) => {
    await db.exec(`SET ROLE authenticated; SELECT set_config('test.uid', '${uid}', false)`);
    try { return await db.query(sql); } finally { await db.exec('RESET ROLE'); }
  };
  const anon = async sql => { await db.exec('SET ROLE anon'); try { return await db.query(sql); } finally { await db.exec('RESET ROLE'); } };
  const lit = v => (v === null ? 'NULL' : `'${v}'`);
  const request = (uid, peer, when = null) => as(uid, `SELECT * FROM public.request_video_call('${peer}', ${lit(when)})`);
  const callOf = async r => r.rows[0].call_id;
  const stateOf = async id => (await db.query(`SELECT state FROM public.video_calls WHERE call_id = '${id}'`)).rows[0].state;
  const closeAll = () => db.exec(`UPDATE public.video_calls SET state = 'ended' WHERE state IN ('requested','scheduled','ringing','active')`);
  const notices = async (receiver, like) =>
    (await db.query(`SELECT message FROM public.notifications WHERE receiver_user_id = '${receiver}' AND message LIKE '${like}'`)).rows.length;

  // --- Only the Eligible OJT Coordinator-Supervisor Pair may start a call ---
  for (const [who, label] of [[STUDENT, 'Student'], [ADVISOR, 'Advisor'], [ADMIN, 'Admin']]) {
    await assert.rejects(() => request(who, S1), /Invalid video call participant/, `${label} must be refused`);
    await assert.rejects(() => request(who, C1, new Date(Date.now() + 864e5).toISOString()), /Invalid video call participant/, `${label} must be refused`);
  }
  await assert.rejects(() => request(OUTSIDER, C1), /not eligible/);
  await assert.rejects(() => request(C1, S2), /not eligible/);
  await assert.rejects(() => request(C1, OUTSIDER), /not eligible/);
  await assert.rejects(() => anon(`SELECT * FROM public.request_video_call('${S1}')`), /permission denied/);
  await assert.rejects(() => as(C1, `INSERT INTO public.video_calls(conversation_id, requested_by, state) VALUES (gen_random_uuid(), '${C1}', 'ringing')`), /permission denied/);
  await assert.rejects(() => as(C1, `UPDATE public.video_calls SET state = 'ended'`), /permission denied/);
  await assert.rejects(() => as(C1, `SELECT public.process_video_call_housekeeping()`), /permission denied/);
  await assert.rejects(() => as(C1, `SELECT public.expire_video_calls(NULL)`), /permission denied/);

  // --- Start now: ring, answer, end ---
  let ring = await request(C1, S1);
  assert.equal(ring.rows[0].state, 'ringing');
  const ringId = await callOf(ring);
  assert.equal(await notices(S1, 'Incoming video call from Coord One'), 1);
  await assert.rejects(() => request(S1, C1), /already has an open video call/);
  await assert.rejects(() => request(C1, S1, new Date(Date.now() + 864e5).toISOString()), /already has an open video call/);
  const callerJoin = (await as(C1, `SELECT * FROM public.join_video_call('${ringId}')`)).rows[0];
  assert.equal(callerJoin.state, 'ringing', 'the caller joining does not answer their own call');
  const answer = (await as(S1, `SELECT * FROM public.join_video_call('${ringId}')`)).rows[0];
  assert.equal(answer.state, 'active');
  assert.equal(answer.room_id, callerJoin.room_id);
  assert.equal(answer.peer_user_id, C1);
  // Outsiders and non-participants cannot read, join, end or cancel it.
  for (const who of [S2, OUTSIDER, STUDENT, ADVISOR, ADMIN]) {
    assert.equal((await as(who, `SELECT * FROM public.video_calls`)).rows.length, 0, 'non-participants read nothing');
    await assert.rejects(() => as(who, `SELECT * FROM public.join_video_call('${ringId}')`), /unavailable/);
    await assert.rejects(() => as(who, `SELECT public.end_video_call('${ringId}')`), /unavailable/);
    await assert.rejects(() => as(who, `SELECT public.cancel_video_call('${ringId}')`), /unavailable/);
  }
  assert.equal((await as(C1, `SELECT * FROM public.video_calls`)).rows.length, 1);
  assert.equal((await as(S1, `SELECT * FROM public.video_calls`)).rows.length, 1);
  // Signalling channel is open to the two participants only, and only while the call is open.
  const topic = `video-call:${answer.room_id}`;
  const canSignal = async uid => (await as(uid, `SELECT public.video_call_can_signal('${topic}') AS ok`)).rows[0].ok;
  assert.equal(await canSignal(C1), true);
  assert.equal(await canSignal(S1), true);
  for (const who of [S2, OUTSIDER, STUDENT, ADVISOR, ADMIN]) assert.equal(await canSignal(who), false);
  assert.equal((await as(C1, `SELECT public.video_call_can_signal('video-call:not-a-uuid') AS ok`)).rows[0].ok, false);
  await as(S1, `SELECT public.end_video_call('${ringId}')`);
  assert.equal(await stateOf(ringId), 'ended');
  assert.equal(await canSignal(C1), false, 'an ended call has no signalling channel');
  await as(S1, `SELECT public.end_video_call('${ringId}')`); // idempotent
  await assert.rejects(() => as(C1, `SELECT * FROM public.join_video_call('${ringId}')`), /not open/);

  // --- Ring timeout: late answer is refused, the call becomes missed ---
  ring = await request(S1, C1);
  const lateId = await callOf(ring);
  await db.exec(`UPDATE public.video_calls SET ring_expires_at = now() - interval '1 second' WHERE call_id = '${lateId}'`);
  await assert.rejects(() => as(C1, `SELECT * FROM public.join_video_call('${lateId}')`), /not open/);
  // The refusal rolls back its own write, so the housekeeping job is what persists 'missed'.
  await db.query(`SELECT * FROM public.process_video_call_housekeeping()`);
  assert.equal(await stateOf(lateId), 'missed');
  assert.equal(await notices(C1, 'Missed video call'), 1);

  // --- Callee declines a ringing call; caller cancels their own ---
  const declineId = await callOf(await request(C1, S1));
  assert.equal((await as(S1, `SELECT public.cancel_video_call('${declineId}') AS s`)).rows[0].s, 'declined');
  const cancelRing = await callOf(await request(C1, S1));
  assert.equal((await as(C1, `SELECT public.cancel_video_call('${cancelRing}') AS s`)).rows[0].s, 'cancelled');

  // --- Scheduling: request, propose another time, accept, join window ---
  const soon = mins => new Date(Date.now() + mins * 60000).toISOString();
  await assert.rejects(() => request(C1, S1, soon(-30)), /within the next 60 days/);
  await assert.rejects(() => request(C1, S1, soon(60 * 24 * 61)), /within the next 60 days/);
  const reqId = await callOf(await request(C1, S1, soon(24 * 60)));
  assert.equal(await stateOf(reqId), 'requested');
  assert.equal(await notices(S1, 'Video call requested by Coord One'), 1);
  await assert.rejects(() => as(C1, `SELECT public.respond_video_call('${reqId}', 'accept')`), /can no longer be answered/);
  await assert.rejects(() => as(S2, `SELECT public.respond_video_call('${reqId}', 'accept')`), /unavailable/);
  await assert.rejects(() => as(STUDENT, `SELECT public.respond_video_call('${reqId}', 'accept')`), /Invalid video call response/);
  await assert.rejects(() => as(S1, `SELECT public.respond_video_call('${reqId}', 'propose')`), /within the next 60 days/);
  await assert.rejects(() => as(S1, `SELECT public.respond_video_call('${reqId}', 'maybe')`), /Invalid video call response/);
  await as(S1, `SELECT public.respond_video_call('${reqId}', 'propose', '${soon(48 * 60)}')`);
  assert.equal((await db.query(`SELECT requested_by FROM public.video_calls WHERE call_id = '${reqId}'`)).rows[0].requested_by, S1);
  await assert.rejects(() => as(S1, `SELECT public.respond_video_call('${reqId}', 'accept')`), /can no longer be answered/);
  await as(C1, `SELECT public.respond_video_call('${reqId}', 'accept')`);
  assert.equal(await stateOf(reqId), 'scheduled');
  assert.equal(await notices(S1, 'Video call accepted by Coord One'), 1);
  await assert.rejects(() => as(S1, `SELECT * FROM public.join_video_call('${reqId}')`), /has not opened yet/);
  await db.exec(`UPDATE public.video_calls SET scheduled_for = now() + interval '11 minutes' WHERE call_id = '${reqId}'`);
  await assert.rejects(() => as(S1, `SELECT * FROM public.join_video_call('${reqId}')`), /has not opened yet/);
  await db.exec(`UPDATE public.video_calls SET scheduled_for = now() + interval '9 minutes' WHERE call_id = '${reqId}'`);
  const early = (await as(S1, `SELECT * FROM public.join_video_call('${reqId}')`)).rows[0];
  assert.equal(early.state, 'active');
  assert.equal((await as(C1, `SELECT * FROM public.join_video_call('${reqId}')`)).rows[0].room_id, early.room_id, 'the peer joins the same room');
  await as(C1, `SELECT public.end_video_call('${reqId}')`);

  // --- Late join (after 30 min) becomes missed for both ---
  const lateSched = await callOf(await request(C1, S1, soon(5)));
  await as(S1, `SELECT public.respond_video_call('${lateSched}', 'accept')`);
  await db.exec(`UPDATE public.video_calls SET scheduled_for = now() - interval '31 minutes' WHERE call_id = '${lateSched}'`);
  await assert.rejects(() => as(C1, `SELECT * FROM public.join_video_call('${lateSched}')`), /not open/);
  await db.query(`SELECT * FROM public.process_video_call_housekeeping()`);
  assert.equal(await stateOf(lateSched), 'missed');

  // --- Decline and cancel paths ---
  const declinedReq = await callOf(await request(C1, S1, soon(600)));
  await as(S1, `SELECT public.respond_video_call('${declinedReq}', 'decline')`);
  assert.equal(await stateOf(declinedReq), 'declined');
  const cancelReq = await callOf(await request(S1, C1, soon(600)));
  assert.equal((await as(S1, `SELECT public.cancel_video_call('${cancelReq}') AS s`)).rows[0].s, 'cancelled');
  await assert.rejects(() => as(S1, `SELECT public.cancel_video_call('${cancelReq}')`), /can no longer be cancelled/);

  // --- Housekeeping: one reminder per call, stale calls close, expired requests lapse ---
  await closeAll();
  const remId = await callOf(await request(C1, S1, soon(20)));
  await as(S1, `SELECT public.respond_video_call('${remId}', 'accept')`);
  let hk = (await db.query(`SELECT * FROM public.process_video_call_housekeeping()`)).rows[0];
  assert.equal(hk.reminded, 0, 'no reminder earlier than 15 minutes before');
  await db.exec(`UPDATE public.video_calls SET scheduled_for = now() + interval '14 minutes' WHERE call_id = '${remId}'`);
  hk = (await db.query(`SELECT * FROM public.process_video_call_housekeeping()`)).rows[0];
  assert.equal(hk.reminded, 1);
  assert.equal(await notices(C1, 'Video call starting soon'), 1);
  assert.equal(await notices(S1, 'Video call starting soon'), 1);
  hk = (await db.query(`SELECT * FROM public.process_video_call_housekeeping()`)).rows[0];
  assert.equal(hk.reminded, 0, 'the reminder is sent once');
  await as(C1, `SELECT public.cancel_video_call('${remId}')`);
  const staleId = await callOf(await request(C1, S1));
  await as(S1, `SELECT * FROM public.join_video_call('${staleId}')`);
  await db.exec(`UPDATE public.video_calls SET started_at = now() - interval '3 hours' WHERE call_id = '${staleId}'`);
  await db.query(`SELECT * FROM public.process_video_call_housekeeping()`);
  assert.equal(await stateOf(staleId), 'ended', 'a call nobody ended closes after 2 hours');
  const lapseId = await callOf(await request(C1, S1, soon(10)));
  await db.exec(`UPDATE public.video_calls SET scheduled_for = now() - interval '31 minutes' WHERE call_id = '${lapseId}'`);
  await db.query(`SELECT * FROM public.process_video_call_housekeeping()`);
  assert.equal(await stateOf(lapseId), 'cancelled', 'an unanswered request whose time passed lapses');

  // --- Placement ends: no new calls, no joining, history stays readable ---
  await closeAll();
  const keepId = await callOf(await request(C1, S1));
  await db.exec(`UPDATE public.student_assignments SET assignment_status = 'completed'`);
  await assert.rejects(() => as(S1, `SELECT * FROM public.join_video_call('${keepId}')`), /not eligible/);
  await closeAll();
  await assert.rejects(() => request(C1, S1), /not eligible/);
  await assert.rejects(() => request(S1, C1, soon(100)), /not eligible/);
  assert.ok((await as(C1, `SELECT * FROM public.video_calls`)).rows.length > 5, 'history stays readable');

  // --- Deleting the conversation removes its calls ---
  await db.exec(`DELETE FROM public.chat_conversations`);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM public.video_calls`)).rows[0].n, 0);

  console.log('Video call checks passed.');
  await db.close();
}
main().catch(e => { console.error(e); process.exit(1); });
