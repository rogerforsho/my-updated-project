'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canJoinScheduledVideoCall, effectiveVideoCallState, isOpenVideoCall, videoCallRingSecondsLeft, type VideoCallState } from '@ojt/shared';
import VideoCallOverlay from '@/src/components/chat/VideoCallOverlay';
import { CalendarIcon, VideoIcon } from '@/src/components/chat/call-icons';
import { nextQuarterHourManila, scheduleTimeProblem, videoCallStripMode } from '@/src/lib/video-call-ui';
import { cancelVideoCall, requestVideoCall, respondVideoCall } from '@/src/services/videoCalls';

type Call = {
  call_id: string; conversation_id: string; requested_by: string; state: VideoCallState; scheduled_for: string | null;
  ring_expires_at: string | null; started_at: string | null; ended_at: string | null; created_at: string;
};
const COLUMNS = 'call_id, conversation_id, requested_by, state, scheduled_for, ring_expires_at, started_at, ended_at, created_at';
const manila = (iso: string) => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// A date and time typed in Manila time (the only zone the portal uses) as an ISO instant.
const manilaToIso = (date: string, time: string) => new Date(`${date}T${time}:00+08:00`).toISOString();
const todayManila = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

const base = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-[var(--cdm-green)] focus-visible:ring-offset-2 active:scale-[.98] disabled:cursor-not-allowed disabled:opacity-50';
const primary = `${base} bg-[var(--cdm-green)] text-white hover:opacity-90`;
const secondary = `${base} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const danger = `${base} border border-red-200 bg-white text-red-700 hover:bg-red-50`;
const field = 'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-[var(--cdm-green)] focus:ring-2 focus:ring-[var(--cdm-green)]/20';

/** Video Call controls for one Conversation (ADR 0014): start now, schedule, answer, and the call window. */
export default function VideoCallPanel({ supabase, userId, conversationId, counterpartUserId, counterpartName, counterpartRole, counterpartPhotoUrl, eligible, answerCallId, onChanged, compact = false }: {
  supabase: SupabaseClient; userId: string; conversationId: string | null; counterpartUserId: string;
  counterpartName: string; counterpartRole: string; counterpartPhotoUrl?: string | null; eligible: boolean; answerCallId?: string | null;
  /** Called after a call is created so the chat can pick up a conversation that did not exist yet. */
  onChanged?: () => void;
  /** Idle state as one slim row of buttons (no explainer or history line); a ringing or live call still shows in full. */
  compact?: boolean;
}) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [inCall, setInCall] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<'schedule' | 'propose' | null>(null);
  const [date, setDate] = useState(() => nextQuarterHourManila(Date.now()).date);
  const [time, setTime] = useState(() => nextQuarterHourManila(Date.now()).time);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    if (!conversationId) { setCalls([]); return; }
    const { data } = await supabase.from('video_calls').select(COLUMNS).eq('conversation_id', conversationId)
      .order('created_at', { ascending: false }).limit(6).abortSignal(AbortSignal.timeout(12000));
    setCalls((data ?? []) as Call[]);
  }, [conversationId, supabase]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!conversationId) return;
    const channel = supabase.channel(`video-calls-${conversationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_calls', filter: `conversation_id=eq.${conversationId}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [conversationId, load, supabase]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  const shown = useMemo(() => calls.map((call) => ({ ...call, state: effectiveVideoCallState(call, now) })), [calls, now]);
  const open = shown.find((call) => isOpenVideoCall(call.state)) ?? null;
  const history = shown.filter((call) => !isOpenVideoCall(call.state)).slice(0, 3);
  const mine = open?.requested_by === userId;
  const mode = videoCallStripMode({ open: open ? { state: open.state, mine } : null, eligible, inThisCall: !!open && inCall === open.call_id });

  // Answering from the incoming-call banner arrives with ?answer=<call id>.
  useEffect(() => {
    if (answerCallId && open?.call_id === answerCallId && open.state === 'ringing' && !mine && !inCall) setInCall(answerCallId);
  }, [answerCallId, open, mine, inCall]);
  // Close the window if the call ended on the other side before anyone connected.
  useEffect(() => { if (inCall && !open) setInCall(null); }, [inCall, open]);

  async function run(action: () => Promise<{ error: { message: string } | null }>, after?: () => void) {
    if (busy) return;
    setBusy(true); setError('');
    const result = await action();
    if (result.error) setError(result.error.message); else after?.();
    await load();
    setBusy(false);
  }
  async function startNow() {
    setBusy(true); setError('');
    const result = await requestVideoCall({ counterpartUserId });
    if (result.error || !result.data) setError(result.error?.message ?? 'The call could not be started.');
    else setInCall(result.data.call_id);
    await load();
    onChanged?.();
    setBusy(false);
  }
  const chosenIso = () => manilaToIso(date, time);
  const when = open?.scheduled_for ? manila(open.scheduled_for) : '';

  // Any time of day is allowed; only a time that has already passed is refused, before anything is sent.
  const guardedConfirm = (send: () => void) => {
    const problem = scheduleTimeProblem(date, time, Date.now());
    if (problem) { setError(problem); return; }
    setError('');
    send();
  };
  const openPicker = (kind: 'schedule' | 'propose') => {
    const start = nextQuarterHourManila(Date.now());
    setDate(start.date); setTime(start.time); setError(''); setPicking(kind);
  };

  const picker = (confirmLabel: string, onConfirm: () => void) => (
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-xs font-medium text-slate-600">Date
        <input type="date" value={date} min={todayManila()} onChange={(e) => setDate(e.target.value)} className={field} /></label>
      <label className="grid gap-1 text-xs font-medium text-slate-600">Time (Manila)
        <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className={field} /></label>
      <button type="button" disabled={busy || !date || !time} onClick={() => guardedConfirm(onConfirm)} className={primary}>{confirmLabel}</button>
      <button type="button" onClick={() => setPicking(null)} className={secondary}>Back</button>
    </div>
  );

  // Title, detail and actions for each mode. One row; the actions sit on the right and wrap under the text on a phone.
  let title = ''; let detail = ''; let tone: 'plain' | 'live' | 'ring' = 'plain'; let actions: React.ReactNode = null;
  if (mode === 'unavailable') { title = 'Video calls unavailable'; detail = `You need an active shared placement with ${counterpartName}.`; }
  else if (mode === 'idle') {
    title = 'Video call'; detail = `Talk with ${counterpartName} face to face. Calls are never recorded.`;
    actions = <><button type="button" disabled={busy} onClick={() => void startNow()} className={primary}><VideoIcon className="h-4 w-4" />Start call</button>
      <button type="button" disabled={busy} onClick={() => openPicker('schedule')} className={secondary}><CalendarIcon className="h-4 w-4" />Schedule</button></>;
  } else if (mode === 'calling' && open) {
    tone = 'ring'; title = `Calling ${counterpartName}…`; detail = `Rings for ${videoCallRingSecondsLeft(open.ring_expires_at ?? new Date(now), now)} more seconds`;
    actions = <>{inCall !== open.call_id && <button type="button" disabled={busy} onClick={() => setInCall(open.call_id)} className={primary}>Open call window</button>}
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id), () => setInCall(null))} className={danger}>Cancel</button></>;
  } else if (mode === 'incoming' && open) {
    tone = 'ring'; title = `Incoming video call from ${counterpartName}`; detail = 'Answer to join now.';
    actions = <><button type="button" disabled={busy} onClick={() => setInCall(open.call_id)} className={primary}><VideoIcon className="h-4 w-4" />Answer</button>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className={danger}>Decline</button></>;
  } else if (mode === 'waiting' && open) {
    title = 'Request sent'; detail = `${when} · waiting for ${counterpartName} to respond`;
    actions = <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className={secondary}>Cancel request</button>;
  } else if (mode === 'respond' && open) {
    title = `${counterpartName} asked for a video call`; detail = `${when} (Manila time)`;
    actions = <><button type="button" disabled={busy || !eligible} onClick={() => void run(() => respondVideoCall({ callId: open.call_id, action: 'accept' }))} className={primary}>Accept</button>
      <button type="button" disabled={busy || !eligible} onClick={() => openPicker('propose')} className={secondary}>Propose another time</button>
      <button type="button" disabled={busy} onClick={() => void run(() => respondVideoCall({ callId: open.call_id, action: 'decline' }))} className={danger}>Decline</button></>;
  } else if (mode === 'scheduled' && open) {
    const joinable = !!open.scheduled_for && canJoinScheduledVideoCall(open.scheduled_for, now);
    title = 'Video call scheduled'; detail = joinable ? `${when} · the call is open` : `${when} · you can join from 10 minutes before`;
    actions = <><button type="button" disabled={busy || !joinable || !eligible} onClick={() => setInCall(open.call_id)} className={primary}><VideoIcon className="h-4 w-4" />Join</button>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className={secondary}>Cancel</button></>;
  } else if (mode === 'in-call') { tone = 'live'; title = 'You are in this call'; detail = 'The call window is open.'; }
  else if (open) { tone = 'live'; title = 'Call in progress'; detail = `${counterpartName} is in a video call with you.`;
    actions = <button type="button" disabled={busy} onClick={() => setInCall(open.call_id)} className={primary}>Rejoin</button>; }

  const showPicker = picking === 'schedule' ? (mode === 'idle') : picking === 'propose' ? (mode === 'respond') : false;
  const slim = compact && tone === 'plain' && !showPicker && !error;
  const accent = tone === 'live' ? 'border-l-emerald-500 bg-emerald-50/50' : tone === 'ring' ? 'border-l-amber-500 bg-amber-50/50' : 'border-l-transparent bg-white';

  return (
    <section aria-label="Video call" className={`border-b border-slate-100 border-l-4 px-5 ${slim ? 'py-2' : 'py-3.5'} ${accent}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <div className="min-w-0 flex-1 basis-56">
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            {tone !== 'plain' && <span aria-hidden className={`h-2 w-2 rounded-full ${tone === 'live' ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />}{title}
          </p>
          {!slim && <p role={tone === 'ring' ? 'status' : undefined} className="mt-0.5 text-xs text-slate-500">{detail}</p>}
        </div>
        {!showPicker && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {showPicker && <div className="mt-3">{picking === 'schedule'
        ? picker('Send request', () => void run(() => requestVideoCall({ counterpartUserId, scheduledFor: chosenIso() }), () => setPicking(null)))
        : picker('Send new time', () => void run(() => respondVideoCall({ callId: open!.call_id, action: 'propose', scheduledFor: chosenIso() }), () => setPicking(null)))}</div>}
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p>}
      {!slim && history.length > 0 && <p className="mt-2 text-[11px] text-slate-400">Recent: {history.map((call) => `${call.state === 'ended' ? 'call' : `${call.state} call`} · ${manila(call.created_at)}`).join('  ·  ')}</p>}
      {inCall && <VideoCallOverlay supabase={supabase} callId={inCall} peerName={counterpartName} peerRole={counterpartRole} peerPhotoUrl={counterpartPhotoUrl} onClosed={() => { setInCall(null); void load(); }} />}
    </section>
  );
}
