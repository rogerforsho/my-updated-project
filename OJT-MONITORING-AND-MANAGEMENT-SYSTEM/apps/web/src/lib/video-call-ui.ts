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
