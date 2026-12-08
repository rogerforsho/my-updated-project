'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { effectiveVideoCallState } from '@ojt/shared';
import { createClient } from '@/src/lib/supabase/client';

type Ringing = { call_id: string; conversation_id: string; requested_by: string; ring_expires_at: string | null };

/** Rings for an incoming Video Call on any Coordinator/Supervisor page. The Chat page shows its own Answer button instead. */
export default function IncomingVideoCallBanner({ userId, role }: { userId: string; role: 'Coordinator' | 'Supervisor' }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const pathname = usePathname();
  const [ringing, setRinging] = useState<Ringing[]>([]);
  const [now, setNow] = useState(Date.now());
  const chatPath = role === 'Coordinator' ? '/coordinator/chat' : '/supervisor/messages';

  useEffect(() => {
    let current = true;
    const load = async () => {
      const { data } = await supabase.from('video_calls').select('call_id, conversation_id, requested_by, ring_expires_at')
        .eq('state', 'ringing').neq('requested_by', userId).gt('ring_expires_at', new Date().toISOString()).abortSignal(AbortSignal.timeout(12000));
      if (current) setRinging((data ?? []) as Ringing[]);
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
  return (
    <div role="alert" className="fixed left-1/2 top-4 z-[90] flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-[var(--cdm-green)] px-4 py-3 text-white shadow-xl">
      <b className="text-sm">Incoming video call</b>
      <button type="button" onClick={() => router.push(`${chatPath}?conversation=${call.conversation_id}&answer=${call.call_id}`)}
        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white">Answer</button>
    </div>
  );
}
