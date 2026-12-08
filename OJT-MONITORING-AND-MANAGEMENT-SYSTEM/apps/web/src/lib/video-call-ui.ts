// Pure decisions for the Video Call screens (ADR 0014), so they can be tested without a browser.

export type VideoCallStripMode =
  | 'unavailable' | 'idle' | 'calling' | 'incoming' | 'waiting' | 'respond' | 'scheduled' | 'in-call' | 'rejoin';

/**
 * What the call panel in a Conversation shows. `open` is the one open call (already corrected for expiry), `mine` whether
 * this user made the latest request, `inThisCall` whether this browser has the call window open for it.
 */
export function videoCallStripMode(input: { open: { state: string; mine: boolean } | null; eligible: boolean; inThisCall: boolean }): VideoCallStripMode {
  const { open, eligible, inThisCall } = input;
  if (!open) return eligible ? 'idle' : 'unavailable';
  if (open.state === 'ringing') return open.mine ? 'calling' : 'incoming';
  if (open.state === 'requested') return open.mine ? 'waiting' : 'respond';
  if (open.state === 'scheduled') return 'scheduled';
  return inThisCall ? 'in-call' : 'rejoin'; // active
}

/** 65 -> "01:05", 3662 -> "1:01:02". */
export function formatCallTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${m}:${sec}` : `${m}:${sec}`;
}

const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // Manila has no daylight saving, so a fixed +08:00 is exact.
const QUARTER_MS = 15 * 60 * 1000;

/** The next quarter hour in Manila time, as the date and time the picker starts on. */
export function nextQuarterHourManila(nowMs: number): { date: string; time: string } {
  const manila = new Date(Math.ceil(nowMs / QUARTER_MS) * QUARTER_MS + MANILA_OFFSET_MS);
  const iso = manila.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Why a picked date and time cannot be sent, or null when it can. A minute of grace matches the database rule. */
export function scheduleTimeProblem(date: string, time: string, nowMs: number): string | null {
  const at = date && time ? Date.parse(`${date}T${time}:00+08:00`) : NaN;
  if (!Number.isFinite(at)) return 'Choose a date and a time.';
  if (at < nowMs - 60 * 1000) return 'Choose a time that has not passed yet.';
  return null;
}
