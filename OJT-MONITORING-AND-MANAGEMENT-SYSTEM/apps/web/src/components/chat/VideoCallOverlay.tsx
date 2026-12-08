'use client';

import { useEffect, useRef } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useVideoCall } from '@/src/components/chat/useVideoCall';

function Video({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

/** Full-screen call window (prototype variant A). Nothing is recorded; closing it hangs up. */
export default function VideoCallOverlay({ supabase, callId, peerName, peerRole, onClosed }: {
  supabase: SupabaseClient; callId: string; peerName: string; peerRole: string; onClosed: () => void;
}) {
  const call = useVideoCall({ supabase, callId, onClosed });
  const waiting = call.connection === 'connecting' && !call.remoteStream;
  const initial = (peerName.trim()[0] ?? '?').toUpperCase();
  return (
    <div role="dialog" aria-modal="true" aria-label={`Video call with ${peerName}`} className="fixed inset-0 z-[100] flex flex-col bg-[#092e1d]/95 text-white">
      <div className="flex items-center gap-3 px-5 py-3">
        <b>{peerName}</b><span className="text-sm text-emerald-100/80">{peerRole} · not recorded</span>
        <span className="flex-1" />
        {call.quality !== 'good' && call.connection !== 'failed' && (
          <span role="status" className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
            {call.quality === 'very_poor' ? 'Connection very poor · video paused' : 'Connection poor'}
          </span>
        )}
      </div>
      <div className="relative grid flex-1 place-items-center p-4">
        <div className="relative grid aspect-video w-[min(900px,92%)] place-items-center overflow-hidden rounded-2xl bg-[#1f3a2c]">
          {call.remoteStream
            ? <Video stream={call.remoteStream} className="h-full w-full object-cover" />
            : <div className="text-center"><div className="mx-auto mb-3 grid h-24 w-24 place-items-center rounded-full bg-white/10 text-5xl">{initial}</div>
                <p role="status" className="text-sm text-emerald-100/90">{call.error || (waiting ? `Calling ${peerName}…` : call.connection === 'failed' ? 'Connection failed' : 'Connecting…')}</p></div>}
        </div>
        <div className="absolute bottom-6 right-6 grid aspect-[4/3] w-44 place-items-center overflow-hidden rounded-xl border-2 border-white/20 bg-[#2c4d3b]">
          {call.localStream && call.camOn ? <Video stream={call.localStream} muted className="h-full w-full -scale-x-100 object-cover" /> : <span className="text-xs">Camera off</span>}
        </div>
      </div>
      <div className="flex justify-center gap-3 p-4">
        <button type="button" onClick={call.toggleMic} aria-pressed={!call.micOn} className="rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold hover:bg-white/25 aria-pressed:bg-white aria-pressed:text-[#0a3824]">{call.micOn ? 'Mute' : 'Unmute'}</button>
        <button type="button" onClick={call.toggleCam} aria-pressed={!call.camOn} className="rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold hover:bg-white/25 aria-pressed:bg-white aria-pressed:text-[#0a3824]">{call.camOn ? 'Camera off' : 'Camera on'}</button>
        <button type="button" onClick={call.hangUp} className="rounded-xl bg-red-700 px-5 py-2.5 text-sm font-semibold hover:bg-red-600">{call.connection === 'failed' ? 'Close' : 'End call'}</button>
      </div>
    </div>
  );
}
