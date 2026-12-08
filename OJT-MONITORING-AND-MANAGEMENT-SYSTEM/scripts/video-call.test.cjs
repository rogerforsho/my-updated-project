// Video Call rules (ADR 0014): the shared TypeScript rules and the SQL migration must agree.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261208000100_coordinator_supervisor_video_calls.sql'), 'utf8');
const T = '2026-12-10T02:00:00.000Z';
const at = new Date(T).getTime();

test('the join window opens 10 minutes before and closes 30 minutes after a scheduled time', async () => {
  const { canJoinScheduledVideoCall, videoCallJoinWindow } = await import('../shared/videoCall.ts');
  assert.deepEqual(videoCallJoinWindow(T), { opensAt: at - 10 * 60_000, closesAt: at + 30 * 60_000 });
  assert.equal(canJoinScheduledVideoCall(T, at - 10 * 60_000 - 1), false);
  assert.equal(canJoinScheduledVideoCall(T, at - 10 * 60_000), true);
  assert.equal(canJoinScheduledVideoCall(T, at + 30 * 60_000), true);
  assert.equal(canJoinScheduledVideoCall(T, at + 30 * 60_000 + 1), false);
});

test('a ringing call has 60 seconds and never goes below zero', async () => {
  const { videoCallRingSecondsLeft, VIDEO_CALL_RING_SECONDS } = await import('../shared/videoCall.ts');
  assert.equal(VIDEO_CALL_RING_SECONDS, 60);
  assert.equal(videoCallRingSecondsLeft(new Date(at + 60_000), at), 60);
  assert.equal(videoCallRingSecondsLeft(new Date(at + 1_500), at), 2);
  assert.equal(videoCallRingSecondsLeft(new Date(at - 5_000), at), 0);
});

test('a requested time must be within the next 60 days, with one minute of grace', async () => {
  const { isValidVideoCallTime } = await import('../shared/videoCall.ts');
  assert.equal(isValidVideoCallTime(new Date(at - 30_000), at), true);
  assert.equal(isValidVideoCallTime(new Date(at - 120_000), at), false);
  assert.equal(isValidVideoCallTime(new Date(at + 60 * 864e5), at), true);
  assert.equal(isValidVideoCallTime(new Date(at + 60 * 864e5 + 1), at), false);
  assert.equal(isValidVideoCallTime('not a date', at), false);
});

test('open states are the ones that block a second call', async () => {
  const { isOpenVideoCall, VIDEO_CALL_STATES } = await import('../shared/videoCall.ts');
  const open = VIDEO_CALL_STATES.filter(isOpenVideoCall).sort();
  assert.deepEqual(open, ['active', 'requested', 'ringing', 'scheduled']);
  const m = sql.match(/video_calls_one_open_per_conversation[\s\S]*?WHERE state IN \(([^)]*)\)/);
  assert.deepEqual(m[1].replace(/'/g, '').split(',').map(s => s.trim()).sort(), open);
});

test('the migration uses the same states and windows as the shared rules', async () => {
  const s = await import('../shared/videoCall.ts');
  const check = sql.match(/video_calls_state_valid CHECK \(state IN\s*\(([^)]*)\)/);
  assert.deepEqual(check[1].replace(/['\s]/g, '').split(',').sort(), [...s.VIDEO_CALL_STATES].sort());
  assert.ok(sql.includes(`interval '${s.VIDEO_CALL_RING_SECONDS} seconds'`), 'migration out of sync with shared rules');
  assert.ok(sql.includes(`now() < v.scheduled_for - interval '${s.VIDEO_CALL_JOIN_EARLY_MINUTES} minutes'`), 'migration out of sync with shared rules');
  assert.ok(sql.includes(`scheduled_for + interval '${s.VIDEO_CALL_JOIN_LATE_MINUTES} minutes'`), 'migration out of sync with shared rules');
  assert.ok(sql.includes(`scheduled_for - interval '${s.VIDEO_CALL_REMINDER_MINUTES} minutes'`), 'migration out of sync with shared rules');
  assert.ok(sql.includes(`now() - interval '${s.VIDEO_CALL_STALE_ACTIVE_HOURS} hours'`), 'migration out of sync with shared rules');
  assert.ok(sql.includes(`now() + interval '${s.VIDEO_CALL_MAX_SCHEDULE_DAYS} days'`), 'migration out of sync with shared rules');
});

test('a screen sees the same expiries the database will persist', async () => {
  const { effectiveVideoCallState } = await import('../shared/videoCall.ts');
  const row = over => ({ state: 'ringing', scheduled_for: null, ring_expires_at: null, started_at: null, ...over });
  assert.equal(effectiveVideoCallState(row({ ring_expires_at: new Date(at + 1000).toISOString() }), at), 'ringing');
  assert.equal(effectiveVideoCallState(row({ ring_expires_at: new Date(at - 1000).toISOString() }), at), 'missed');
  assert.equal(effectiveVideoCallState(row({ state: 'scheduled', scheduled_for: new Date(at - 29 * 60_000).toISOString() }), at), 'scheduled');
  assert.equal(effectiveVideoCallState(row({ state: 'scheduled', scheduled_for: new Date(at - 31 * 60_000).toISOString() }), at), 'missed');
  assert.equal(effectiveVideoCallState(row({ state: 'requested', scheduled_for: new Date(at - 31 * 60_000).toISOString() }), at), 'cancelled');
  assert.equal(effectiveVideoCallState(row({ state: 'requested', scheduled_for: new Date(at + 60_000).toISOString() }), at), 'requested');
  assert.equal(effectiveVideoCallState(row({ state: 'active', started_at: new Date(at - 3 * 3600_000).toISOString() }), at), 'ended');
  assert.equal(effectiveVideoCallState(row({ state: 'active', started_at: new Date(at - 3600_000).toISOString() }), at), 'active');
  assert.equal(effectiveVideoCallState(row({ state: 'ended' }), at), 'ended');
});
