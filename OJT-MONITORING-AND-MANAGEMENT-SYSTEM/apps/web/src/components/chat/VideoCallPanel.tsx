'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canJoinScheduledVideoCall, effectiveVideoCallState, isOpenVideoCall, videoCallRingSecondsLeft, type VideoCallState } from '@ojt/shared';
import VideoCallOverlay from '@/src/components/chat/VideoCallOverlay';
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
const TIMES = ['08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
const btn = 'rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary = 'rounded-lg bg-[var(--cdm-green)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50';

/** Video Call controls for one Conversation (ADR 0014, prototype variant A): start now, schedule, answer, and the call window. */
export default function VideoCallPanel({ supabase, userId, conversationId, counterpartUserId, counterpartName, counterpartRole, eligible, answerCallId, onChanged }: {
  supabase: SupabaseClient; userId: string; conversationId: string | null; counterpartUserId: string;
  counterpartName: string; counterpartRole: string; eligible: boolean; answerCallId?: string | null;
  /** Called after a call is created so the chat can pick up a conversation that did not exist yet. */
  onChanged?: () => void;
}) {
  const [calls, setCalls] = useState<Call[]>([]);
  const [inCall, setInCall] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<'schedule' | 'propose' | null>(null);
  const [date, setDate] = useState(todayManila());
  const [time, setTime] = useState('10:00');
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

  // Answering from the incoming-call banner arrives with ?answer=<call id>.
  useEffect(() => {
    if (answerCallId && open?.call_id === answerCallId && open.state === 'ringing' && !mine && !inCall) setInCall(answerCallId);
  }, [answerCallId, open, mine, inCall]);
  // Close the window if the call ended on the other side before anyone connected.
  useEffect(() => {
    if (inCall && !open) setInCall(null);
  }, [inCall, open]);

  async function run(action: () => Promise<{ error: { message: string } | null }>, after?: () => void) {
    if (busy) return;
    setBusy(true); setError('');
    const result = await action();
    if (result.error) setError(result.error.message); else after?.();
    await load();
    onChanged?.();
    setBusy(false);
  }
  const chosenIso = () => manilaToIso(date, time);

  async function startNow() {
    setBusy(true); setError('');
    const result = await requestVideoCall({ counterpartUserId });
    if (result.error || !result.data) setError(result.error?.message ?? 'The call could not be started.');
    else setInCall(result.data.call_id);
    await load();
    onChanged?.();
    setBusy(false);
  }

  const picker = (confirmLabel: string, onConfirm: () => void) => (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="vc-date">Date (Manila time)</label>
      <input id="vc-date" type="date" value={date} min={todayManila()} onChange={(e) => setDate(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs" />
      <label className="sr-only" htmlFor="vc-time">Time (Manila time)</label>
      <select id="vc-time" value={time} onChange={(e) => setTime(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-xs">
        {TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <button type="button" disabled={busy || !date} onClick={onConfirm} className={btnPrimary}>{confirmLabel}</button>
      <button type="button" onClick={() => setPicking(null)} className={btn}>Back</button>
      <span className="text-[11px] text-slate-400">Manila time</span>
    </div>
  );

  let body: React.ReactNode;
  if (!eligible && !open) {
    body = <p className="text-xs text-slate-500">Video calls need an active shared placement with {counterpartName}.</p>;
  } else if (!open) {
    body = picking === 'schedule'
      ? picker('Send request', () => void run(() => requestVideoCall({ counterpartUserId, scheduledFor: chosenIso() }), () => setPicking(null)))
      : <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => void startNow()} className={btnPrimary}>📹 Start video call</button>
          <button type="button" disabled={busy} onClick={() => setPicking('schedule')} className={btn}>Schedule</button>
        </div>;
  } else if (open.state === 'ringing' && mine) {
    body = <div className="flex flex-wrap items-center gap-2"><span role="status" className="text-xs font-semibold text-slate-700">Calling {counterpartName}… {videoCallRingSecondsLeft(open.ring_expires_at ?? new Date(now), now)} s</span>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id), () => setInCall(null))} className={btn}>Cancel</button></div>;
  } else if (open.state === 'ringing') {
    body = <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--cdm-green)] px-3 py-2 text-white">
      <b className="text-sm">Incoming video call from {counterpartName}</b><span className="flex-1" />
      <button type="button" disabled={busy} onClick={() => setInCall(open.call_id)} className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">Answer</button>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold">Decline</button></div>;
  } else if (open.state === 'requested' && mine) {
    body = <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-700">Waiting for {counterpartName} to answer your request for <b>{open.scheduled_for ? manila(open.scheduled_for) : ''}</b></span>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className={btn}>Cancel request</button></div>;
  } else if (open.state === 'requested') {
    body = <div><p className="text-xs text-slate-700">{counterpartName} asked for a video call on <b>{open.scheduled_for ? manila(open.scheduled_for) : ''}</b> (Manila time)</p>
      {picking === 'propose'
        ? picker('Send new time', () => void run(() => respondVideoCall({ callId: open.call_id, action: 'propose', scheduledFor: chosenIso() }), () => setPicking(null)))
        : <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy || !eligible} onClick={() => void run(() => respondVideoCall({ callId: open.call_id, action: 'accept' }))} className={btnPrimary}>Accept</button>
            <button type="button" disabled={busy || !eligible} onClick={() => setPicking('propose')} className={btn}>Propose another time</button>
            <button type="button" disabled={busy} onClick={() => void run(() => respondVideoCall({ callId: open.call_id, action: 'decline' }))} className={btn}>Decline</button></div>}</div>;
  } else if (open.state === 'scheduled') {
    const joinable = !!open.scheduled_for && canJoinScheduledVideoCall(open.scheduled_for, now);
    body = <div className="flex flex-wrap items-center gap-2"><span className="text-xs text-slate-700">Video call with {counterpartName}: <b>{open.scheduled_for ? manila(open.scheduled_for) : ''}</b></span>
      <button type="button" disabled={busy || !joinable || !eligible} onClick={() => setInCall(open.call_id)} className={btnPrimary}>Join</button>
      <button type="button" disabled={busy} onClick={() => void run(() => cancelVideoCall(open.call_id))} className={btn}>Cancel</button>
      {!joinable && <span className="text-[11px] text-slate-400">Join opens 10 minutes before</span>}</div>;
  } else {
    body = <div className="flex flex-wrap items-center gap-2"><span className="text-xs font-semibold text-emerald-700">Video call in progress</span>
      <button type="button" disabled={busy} onClick={() => setInCall(open.call_id)} className={btnPrimary}>Rejoin</button></div>;
  }

  return (
    <div className="border-b border-slate-100 bg-white px-5 py-3" aria-label="Video call">
      {body}
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      {history.length > 0 && <p className="mt-2 text-[11px] text-slate-400">{history.map((call) => `${call.state === 'ended' ? 'Video call' : `Video call ${call.state}`} · ${manila(call.created_at)}`).join('  ·  ')}</p>}
      {inCall && <VideoCallOverlay supabase={supabase} callId={inCall} peerName={counterpartName} peerRole={counterpartRole} onClosed={() => { setInCall(null); void load(); }} />}
    </div>
  );
}
