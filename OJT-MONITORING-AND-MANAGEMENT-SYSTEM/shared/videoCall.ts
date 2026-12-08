// Video Call rules (ADR 0014). Mirrored in supabase/migrations/20261208000100_coordinator_supervisor_video_calls.sql;
// scripts/video-call.test.cjs fails if the two drift apart.

export const VIDEO_CALL_STATES = [
  'requested', 'scheduled', 'declined', 'cancelled', 'ringing', 'active', 'ended', 'missed',
] as const;
export type VideoCallState = (typeof VIDEO_CALL_STATES)[number];

/** A pair may have at most one call in one of these states. */
export const VIDEO_CALL_OPEN_STATES: readonly VideoCallState[] = ['requested', 'scheduled', 'ringing', 'active'];

export const VIDEO_CALL_RING_SECONDS = 60;
export const VIDEO_CALL_JOIN_EARLY_MINUTES = 10;
export const VIDEO_CALL_JOIN_LATE_MINUTES = 30;
export const VIDEO_CALL_REMINDER_MINUTES = 15;
export const VIDEO_CALL_STALE_ACTIVE_HOURS = 2;
export const VIDEO_CALL_MAX_SCHEDULE_DAYS = 60;

const MIN = 60_000;

export const isOpenVideoCall = (state: VideoCallState) => VIDEO_CALL_OPEN_STATES.includes(state);

/** The window in which a scheduled call can be joined, as epoch milliseconds. */
export function videoCallJoinWindow(scheduledFor: string | Date) {
  const at = new Date(scheduledFor).getTime();
  return { opensAt: at - VIDEO_CALL_JOIN_EARLY_MINUTES * MIN, closesAt: at + VIDEO_CALL_JOIN_LATE_MINUTES * MIN };
}

/** Whether the Join button should be enabled for a scheduled call. The database re-checks at join time. */
export function canJoinScheduledVideoCall(scheduledFor: string | Date, now: number = Date.now()) {
  const { opensAt, closesAt } = videoCallJoinWindow(scheduledFor);
  return now >= opensAt && now <= closesAt;
}

/** Whole seconds a ringing call has left (0 once it has timed out). */
export function videoCallRingSecondsLeft(ringExpiresAt: string | Date, now: number = Date.now()) {
  return Math.max(0, Math.ceil((new Date(ringExpiresAt).getTime() - now) / 1000));
}

/** Whether a requested time is acceptable: not in the past (1 min grace) and within the scheduling horizon. */
export function isValidVideoCallTime(scheduledFor: string | Date, now: number = Date.now()) {
  const at = new Date(scheduledFor).getTime();
  return Number.isFinite(at) && at >= now - MIN && at <= now + VIDEO_CALL_MAX_SCHEDULE_DAYS * 24 * 60 * MIN;
}
