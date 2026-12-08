'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useVideoCall } from '@/src/components/chat/useVideoCall';
import Avatar from '@/src/components/Avatar';
import { formatCallTime } from '@/src/lib/video-call-ui';
import { ExpandIcon, HangUpIcon, LockIcon, MicIcon, MicOffIcon, ShrinkIcon, SignalIcon, VideoIcon, VideoOffIcon } from '@/src/components/chat/call-icons';

function Video({ stream, muted, mirror, className }: { stream: MediaStream | null; muted?: boolean; mirror?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={`${className ?? ''} ${mirror ? '-scale-x-100' : ''}`} />;
}

function ControlButton({ label, shortcut, pressed, danger, wide, onClick, children }: {
  label: string; shortcut?: string; pressed?: boolean; danger?: boolean; wide?: boolean; onClick: () => void; children: React.ReactNode;
}) {
  const tone = danger ? 'bg-red-600 text-white hover:bg-red-500'
    : pressed ? 'bg-red-600/90 text-white hover:bg-red-500'
    : 'bg-white/10 text-white hover:bg-white/20';
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-pressed={danger ? undefined : !!pressed} title={shortcut ? `${label} (${shortcut})` : label}
      className={`flex ${wide ? 'min-w-[5.5rem]' : 'min-w-[4.5rem]'} flex-col items-center gap-1 rounded-xl px-3 py-2.5 text-[11px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white active:scale-95 ${tone}`}>
      {children}
    </button>
  );
}

/** Full-screen call window. Rendered on document.body: the portal's main area is transformed, which would pin a fixed window to it. */
export default function VideoCallOverlay({ supabase, callId, peerName, peerRole, peerPhotoUrl, onClosed }: {
  supabase: SupabaseClient; callId: string; peerName: string; peerRole: string; peerPhotoUrl?: string | null; onClosed: () => void;
}) {
  const call = useVideoCall({ supabase, callId, onClosed });
  const rootRef = useRef<HTMLDivElement>(null);
  const [seconds, setSeconds] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const connected = call.connection === 'connected' || (call.connection === 'poor');
  const { toggleMic, toggleCam } = call;

  useEffect(() => {
    if (!connected) return;
    const started = Date.now() - seconds * 1000;
    const timer = setInterval(() => setSeconds((Date.now() - started) / 1000), 1000);
    return () => clearInterval(timer);
    // The clock restarts only when the connection is first made, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    rootRef.current?.focus();
    const onFullscreen = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFullscreen);
    return () => { document.body.style.overflow = previous; document.removeEventListener('fullscreenchange', onFullscreen); if (document.fullscreenElement) void document.exitFullscreen(); };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'm') { event.preventDefault(); toggleMic(); }
      if (event.key === 'v') { event.preventDefault(); toggleCam(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleMic, toggleCam]);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen(); else void rootRef.current?.requestFullscreen?.();
  }, []);

  const failed = call.connection === 'failed';
  const status = call.error ? call.error
    : failed ? 'The connection failed.'
    : call.connection === 'poor' ? 'Reconnecting…'
    : call.peerJoined ? 'Connecting…'
    : `Calling ${peerName}…`;
  const level = call.quality === 'very_poor' ? 1 : call.quality === 'poor' ? 2 : 3;
  const levelLabel = level === 3 ? 'Good connection' : level === 2 ? 'Weak connection' : 'Very weak connection, video paused';

  return createPortal(
    <div ref={rootRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Video call with ${peerName}`}
      className="fixed inset-0 z-[100] flex flex-col bg-[#0b1710] text-white outline-none">
      <header className="flex h-14 shrink-0 items-center gap-3 px-4 sm:px-6">
        <Avatar name={peerName} url={peerPhotoUrl} sizeClass="h-9 w-9" textClass="text-sm" tintClass="bg-white/10 text-white" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{peerName}</p>
          <p className="truncate text-xs text-white/60">{peerRole}</p>
        </div>
        <span className="hidden items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/80 sm:inline-flex"><LockIcon className="h-3.5 w-3.5" />Not recorded</span>
        <span className="flex-1" />
        {connected && <span role="timer" aria-label="Call length" className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold tabular-nums">{formatCallTime(seconds)}</span>}
        {connected && <span title={levelLabel} aria-label={levelLabel} className={`inline-flex items-center rounded-full bg-white/10 p-1.5 ${level === 3 ? 'text-emerald-300' : level === 2 ? 'text-amber-300' : 'text-red-300'}`}><SignalIcon level={level as 1 | 2 | 3} /></span>}
        <button type="button" onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title={fullscreen ? 'Exit full screen' : 'Full screen'}
          className="rounded-lg p-2 text-white/80 outline-none transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-white">{fullscreen ? <ShrinkIcon /> : <ExpandIcon />}</button>
      </header>

      <div className="relative min-h-0 flex-1 px-3 pb-3 sm:px-6">
        <div className="relative h-full overflow-hidden rounded-2xl bg-[#13241a] ring-1 ring-white/10">
          {call.remoteStream
            ? <Video stream={call.remoteStream} className="h-full w-full object-contain" />
            : <div className="grid h-full place-items-center px-6 text-center">
                <div>
                  <div className="relative mx-auto mb-5 grid h-28 w-28 place-items-center">
                    {!failed && <span className="absolute inset-0 animate-ping rounded-full bg-white/10" />}
                    <Avatar name={peerName} url={peerPhotoUrl} sizeClass="relative h-28 w-28" textClass="text-5xl font-semibold" tintClass="bg-white/10 text-white" />
                  </div>
                  <p className="text-lg font-semibold">{peerName}</p>
                  <p role="status" aria-live="polite" className={`mx-auto mt-1 max-w-md text-sm ${failed ? 'text-red-200' : 'text-white/70'}`}>{status}</p>
                </div>
              </div>}
          {call.quality !== 'good' && call.remoteStream && (
            <p role="status" className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">{levelLabel}</p>
          )}
          <div className="absolute bottom-3 right-3 aspect-video w-36 overflow-hidden rounded-xl bg-[#1f3a2c] shadow-lg ring-1 ring-white/20 sm:w-56">
            {call.localStream && call.camOn
              ? <Video stream={call.localStream} muted mirror className="h-full w-full object-cover" />
              : <div className="grid h-full place-items-center"><span className="grid h-12 w-12 place-items-center rounded-full bg-white/10 text-lg font-semibold">You</span></div>}
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium">
              {!call.micOn && <MicOffIcon className="h-3 w-3 text-red-300" />}You
            </span>
          </div>
        </div>
      </div>

      <footer className="flex shrink-0 justify-center px-3 pb-5 pt-1">
        <div className="flex items-center gap-2 rounded-2xl bg-black/40 p-2 ring-1 ring-white/10 backdrop-blur">
          <ControlButton label={call.micOn ? 'Mute microphone' : 'Unmute microphone'} shortcut="M" pressed={!call.micOn} onClick={toggleMic}>
            {call.micOn ? <MicIcon /> : <MicOffIcon />}<span>{call.micOn ? 'Mute' : 'Unmute'}</span>
          </ControlButton>
          <ControlButton label={call.camOn ? 'Turn camera off' : 'Turn camera on'} shortcut="V" pressed={!call.camOn} onClick={toggleCam}>
            {call.camOn ? <VideoIcon /> : <VideoOffIcon />}<span>{call.camOn ? 'Camera' : 'Camera off'}</span>
          </ControlButton>
          <span className="mx-1 h-8 w-px bg-white/15" />
          <ControlButton label={failed ? 'Close' : 'End call'} danger wide onClick={call.hangUp}>
            <HangUpIcon /><span>{failed ? 'Close' : 'End call'}</span>
          </ControlButton>
        </div>
      </footer>
    </div>,
    document.body,
  );
}
