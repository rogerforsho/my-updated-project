'use client';

import { useCallback, useEffect, useState } from 'react';
import Alert from '@/src/components/ui/Alert';
import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { Users } from '@/src/components/ui/Icons';
import AdvisorChatDrawer from '@/src/components/advisor/AdvisorChatDrawer';
import { listAdvisorConversations, type AdvisorConversationItem } from '@/src/services/advisorChat';

export default function AdvisorMessagesPage() {
  const [items, setItems] = useState<AdvisorConversationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ id: string; name: string } | null>(null);

  const load = useCallback(async () => {
    const result = await listAdvisorConversations();
    setLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setError('');
    setItems(result.data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Messages</h1>
      <p className="text-sm text-slate-500 mt-0.5 mb-6">Your conversations with your advisees. Students reply from the mobile app.</p>
      {error && <div className="mb-4"><Alert type="error" message={error} /></div>}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? <RowsLoading label="Loading messages" /> : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Users className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm">No advisees assigned to you yet.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map(i => (
              <li key={i.student_id}>
                <button type="button" onClick={() => setOpen({ id: i.student_id, name: i.full_name })}
                  className="flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${i.unread ? 'bg-[var(--cdm-green)]' : 'bg-transparent'}`} aria-label={i.unread ? 'Unread reply' : undefined} />
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${i.unread ? 'font-bold' : 'font-medium'} text-slate-900 dark:text-white`}>{i.full_name}</span>
                    <span className="block truncate text-xs text-slate-500">{i.last_message ?? 'No messages yet'}</span>
                  </span>
                  {i.last_at && <span className="shrink-0 text-xs text-slate-400">{new Date(i.last_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' })}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <AdvisorChatDrawer studentId={open?.id ?? null} studentName={open?.name ?? ''} onClose={() => setOpen(null)} onRead={load} />
    </div>
  );
}
