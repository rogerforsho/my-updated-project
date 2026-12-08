'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { VideoCallSession, type CallConnection, type PeerLike, type SignalMessage } from '@/src/lib/video-call-session';
import { cancelVideoCall, endVideoCall, joinVideoCall } from '@/src/services/videoCalls';

const SAMPLE_MS = 4000;

/** Joins a Video Call: server join (pair + window checks), camera, private signalling channel, WebRTC. */
export function useVideoCall({ supabase, callId, onClosed }: { supabase: SupabaseClient; callId: string | null; onClosed: () => void }) {
  const [connection, setConnection] = useState<CallConnection>('connecting');
  const [peerJoined, setPeerJoined] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [quality, setQuality] = useState<'good' | 'poor' | 'very_poor'>('good');
  const [error, setError] = useState('');
  const hangUpRef = useRef<() => void>(() => {});
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  useEffect(() => {
    if (!callId) return;
    let cancelled = false;
    let session: VideoCallSession | null = null;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let channel: ReturnType<SupabaseClient['channel']> | null = null;
    let finished = false;
    setConnection('connecting'); setError(''); setRemoteStream(null); setQuality('good'); setMicOn(true); setCamOn(true);

    const finish = (notifyPeer: boolean, endOnServer: boolean) => {
      if (finished) return;
      finished = true;
      if (timer) clearInterval(timer);
      session?.close(notifyPeer);
      stream?.getTracks().forEach((track) => track.stop());
      if (channel) void supabase.removeChannel(channel);
      // Ends an active call; a call that never connected is still ringing, so cancel it instead.
      if (endOnServer) void endVideoCall(callId).then((result) => { if (result.error) void cancelVideoCall(callId); });
      setLocalStream(null);
      onClosedRef.current();
    };
    hangUpRef.current = () => finish(true, true);

    (async () => {
      const joined = await joinVideoCall(callId);
      if (cancelled) return;
      if (joined.error || !joined.data) { setError(joined.error?.message ?? 'Could not join the video call.'); setConnection('failed'); return; }
      const room = joined.data;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: { width: { ideal: 960 }, height: { ideal: 540 } } })
          .catch(() => navigator.mediaDevices.getUserMedia({ audio: true })); // no camera: join with audio only
      } catch (mediaError) {
        const name = (mediaError as { name?: string })?.name;
        if (!cancelled) {
          setError(name === 'NotFoundError' ? 'No microphone was found on this device.'
            : 'Camera and microphone are blocked. Click the lock icon next to the address, allow Camera and Microphone for this site, then try again.');
          setConnection('failed');
        }
        return;
      }
      if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
      setLocalStream(stream);
      if (!stream.getVideoTracks().length) setCamOn(false);

      channel = supabase.channel(`video-call:${room.room_id}`, { config: { private: true, broadcast: { self: false } } });
      session = new VideoCallSession({
        userId: (await supabase.auth.getUser()).data.user?.id ?? '',
        peerUserId: room.peer_user_id,
        createPeer: () => new RTCPeerConnection({ iceServers: room.iceServers }) as unknown as PeerLike,
        send: (message) => { void channel?.send({ type: 'broadcast', event: 'signal', payload: message }); },
        onRemoteStream: (remote) => setRemoteStream(remote as MediaStream),
        onPeerJoined: () => setPeerJoined(true),
        onConnection: (state) => {
          setConnection(state);
          if (state === 'ended') finish(false, true);
        },
      });
      channel.on('broadcast', { event: 'signal' }, ({ payload }) => { void session?.handle(payload as SignalMessage); })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED' && stream) session?.start(stream);
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { setError('The call connection could not be opened.'); setConnection('failed'); }
        });

      let veryPoorInARow = 0;
      timer = setInterval(async () => {
        const level = await session?.sample();
        if (!level || finished) return;
        setQuality(level);
        veryPoorInARow = level === 'very_poor' ? veryPoorInARow + 1 : 0;
        if (veryPoorInARow >= 2) { // audio-only fallback on a very weak link
          stream?.getVideoTracks().forEach((track) => { track.enabled = false; });
          setCamOn(false);
        }
      }, SAMPLE_MS);
    })();

    return () => { cancelled = true; finish(true, false); };
  }, [callId, supabase]);

  const toggleMic = useCallback(() => {
    setMicOn((on) => { localStream?.getAudioTracks().forEach((track) => { track.enabled = !on; }); return !on; });
  }, [localStream]);
  const toggleCam = useCallback(() => {
    setCamOn((on) => { localStream?.getVideoTracks().forEach((track) => { track.enabled = !on; }); return !on; });
  }, [localStream]);

  return { connection, peerJoined, localStream, remoteStream, micOn, camOn, quality, error, toggleMic, toggleCam, hangUp: () => hangUpRef.current() };
}
