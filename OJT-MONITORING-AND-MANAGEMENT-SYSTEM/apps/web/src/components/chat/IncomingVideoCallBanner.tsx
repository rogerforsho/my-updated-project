'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { effectiveVideoCallState } from '@ojt/shared';
import { createClient } from '@/src/lib/supabase/client';
import { VideoIcon } from '@/src/components/chat/call-icons';
import Avatar from '@/src/components/Avatar';
import { useProfilePhotos } from '@/src/components/useProfilePhotos';
import { cancelVideoCall } from '@/src/services/videoCalls';

type Ringing = { call_id: string; conversation_id: string; requested_by: string; ring_expires_at: string | null };

/** Rings for an incoming Video Call on any Coordinator/Supervisor page. The Chat page shows its own Answer button instead. */
export default function IncomingVideoCallBanner({ userId, role }: { userId: string; role: 'Coordinator' | 'Supervisor' }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const pathname = usePathname();
  const [ringing, setRinging] = useState<Ringing[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now());
  const photos = useProfilePhotos(supabase, ringing.map((item) => item.requested_by));
  const chatPath = role === 'Coordinator' ? '/coordinator/chat' : '/supervisor/messages';

  useEffect(() => {
    let current = true;
    const load = async () => {
      const { data } = await supabase.from('video_calls').select('call_id, conversation_id, requested_by, ring_expires_at')
        .eq('state', 'ringing').neq('requested_by', userId).gt('ring_expires_at', new Date().toISOString()).abortSignal(AbortSignal.timeout(12000));
      if (!current) return;
      setRinging((data ?? []) as Ringing[]);
      if (data?.length) {
        const { data: contacts } = await supabase.rpc('list_chat_contacts');
        if (current && contacts) setNames(Object.fromEntries((contacts as { conversation_id: string | null; counterpart_name: string }[])
          .filter((c) => c.conversation_id).map((c) => [c.conversation_id as string, c.counterpart_name])));
      }
    };
    void load();
    const channel = supabase.channel(`incoming-video-calls-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_calls' }, () => { void load(); })
      .subscribe();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { current = false; clearInterval(tick); void supabase.removeChannel(channel); };
  }, [supabase, userId]);

  const call = ringing.find((item) => effectiveVideoCallState({ state: 'ringing', scheduled_for: null, ring_expires_at: item.ring_expires_at, started_at: null }, now) === 'ringing');
  if (!call || pathname.startsWith(chatPath)) return null;
  const name = names[call.conversation_id] ?? 'A colleague';
  return (
    <div role="alertdialog" aria-label="Incoming video call" className="fixed right-4 top-4 z-[90] flex w-[min(92vw,380px)] items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl">
      <span className="relative h-11 w-11 shrink-0">
        <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-[var(--cdm-green)]/30" />
        <Avatar name={name} url={photos[call.requested_by]} sizeClass="relative h-11 w-11" textClass="text-base" tintClass="bg-[var(--cdm-green)] text-white" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900">{name}</p>
        <p className="text-xs text-slate-500">Incoming video call</p>
      </div>
      <button type="button" onClick={() => void cancelVideoCall(call.call_id).then(() => setRinging((items) => items.filter((item) => item.call_id !== call.call_id)))}
        className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 outline-none transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-500">Decline</button>
      <button type="button" onClick={() => router.push(`${chatPath}?conversation=${call.conversation_id}&answer=${call.call_id}`)}
        className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--cdm-green)] px-3 py-2 text-xs font-semibold text-white outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--cdm-green)] focus-visible:ring-offset-2"><VideoIcon className="h-4 w-4" />Answer</button>
    </div>
  );
}
