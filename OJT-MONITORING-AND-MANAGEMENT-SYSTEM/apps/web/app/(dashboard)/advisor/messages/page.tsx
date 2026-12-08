'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/src/lib/supabase/client';
import { useProfilePhotos } from '@/src/components/useProfilePhotos';
import Alert from '@/src/components/ui/Alert';
import StatCard from '@/src/components/ui/StatCard';
import AdvisorInbox, { Initials } from '@/src/components/advisor/AdvisorInbox';
import AdvisorThread from '@/src/components/advisor/AdvisorThread';
import { getAdvisorDashboard, type AdvisorSummary } from '@/src/services/advisorDashboard';
import { listAdvisorConversations, type AdvisorConversationItem } from '@/src/services/advisorChat';

const CARD = 'flex min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900';

export default function AdvisorMessagesPage() {
  const [items, setItems] = useState<AdvisorConversationItem[]>([]);
  const [summary, setSummary] = useState<AdvisorSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selected, setSelected] = useState<AdvisorConversationItem | null>(null);
  const supabase = useMemo(() => createClient(), []);
  const photos = useProfilePhotos(supabase, items.map((item) => item.user_id));

  const load = useCallback(async () => {
    const result = await listAdvisorConversations();
    setLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setError('');
    setItems(result.data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    // Only the snapshot counts are needed; a failure just leaves the tiles at their fallback.
    getAdvisorDashboard(1, 1, { search: '', filter: 'all', section: '' }).then(r => { if (r.data) setSummary(r.data.summary); });
  }, []);

  const waiting = items.filter(i => i.unread).length;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Messages</h1>
        <p className="text-sm text-slate-500 mt-0.5">Your conversations with your advisees. Students reply from the mobile app.</p>
      </div>
      {error && <div className="mb-4"><Alert type="error" message={error} /></div>}

      <section aria-label="Message snapshot" className="mb-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatCard label="Total advisees" value={summary?.total ?? items.length} note="Assigned to you" onClick={() => setUnreadOnly(false)} active={!unreadOnly} />
        <StatCard label="Waiting for your reply" value={waiting} note="Unread replies" onClick={() => setUnreadOnly(true)} active={unreadOnly} alert={waiting > 0} />
        <StatCard label="Needs attention" value={summary?.needs_attention ?? 0} note="Rejected document or no recent time-in" alert={(summary?.needs_attention ?? 0) > 0} />
      </section>

      <div className="grid gap-4 lg:h-[calc(100vh-24rem)] lg:min-h-[440px] lg:grid-cols-[380px_1fr]">
        <section aria-label="Conversations" className={`${CARD} h-[60vh] lg:h-auto ${selected ? 'max-lg:hidden' : ''}`}>
          <AdvisorInbox items={items} loading={loading} selectedId={selected?.student_id ?? null} onSelect={setSelected} unreadOnly={unreadOnly} onUnreadOnly={setUnreadOnly} photos={photos} />
        </section>
        <section aria-label="Conversation" className={`${CARD} h-[70vh] lg:h-auto ${selected ? '' : 'max-lg:hidden'}`}>
          {selected ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
                <button type="button" onClick={() => setSelected(null)} className="text-sm font-medium text-[var(--cdm-green)] lg:hidden">Back</button>
                <Initials name={selected.full_name} url={photos[selected.user_id]} />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900 dark:text-white">{selected.full_name}</p>
                  <p className="text-xs text-slate-500">{selected.student_number}</p>
                </div>
              </div>
              <AdvisorThread studentId={selected.student_id} onRead={load} />
            </>
          ) : (
            <p className="m-auto p-8 text-sm text-slate-500">Pick an advisee to open the conversation.</p>
          )}
        </section>
      </div>
    </div>
  );
}
