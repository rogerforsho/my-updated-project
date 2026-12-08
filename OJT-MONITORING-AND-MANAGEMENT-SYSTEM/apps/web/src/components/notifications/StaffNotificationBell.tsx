'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell } from '@/src/components/ui/Icons';
import { createClient } from '@/src/lib/supabase/client';

type Item = { notification_id: string; message: string; notification_date: string; status: string; related_conversation_id: string | null };
const PAGE = 15;

/**
 * Bell with an unread count and a dropdown of recent notifications. Replaces the old Notifications page.
 * RLS limits both the reads and the status updates to the signed-in user's own rows.
 */
export default function StaffNotificationBell({ userId, role }: { userId: string; role: 'Coordinator' | 'Supervisor' | 'Advisor' }) {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [limit, setLimit] = useState(PAGE);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const chatPath = role === 'Coordinator' ? '/coordinator/chat' : role === 'Advisor' ? '/advisor/messages' : '/supervisor/messages';

  const loadCount = useCallback(async () => {
    const { count, error } = await createClient().from('notifications').select('notification_id', { count: 'exact', head: true })
      .eq('receiver_user_id', userId).eq('status', 'unread').abortSignal(AbortSignal.timeout(12000));
    setFailed(Boolean(error));
    if (!error) setUnread(count ?? 0);
  }, [userId]);

  const loadItems = useCallback(async (size: number) => {
    setLoading(true);
    const { data, count, error } = await createClient().from('notifications')
      .select('notification_id, message, notification_date, status, related_conversation_id', { count: 'exact' })
      .eq('receiver_user_id', userId).order('notification_date', { ascending: false }).range(0, size - 1)
      .abortSignal(AbortSignal.timeout(12000));
    setLoading(false);
    if (error) { setListError('Could not load notifications.'); return; }
    setListError(''); setItems((data ?? []) as Item[]); setTotal(count ?? 0);
  }, [userId]);

  useEffect(() => {
    void loadCount();
    const channel = createClient().channel(`notification-bell-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `receiver_user_id=eq.${userId}` }, () => { void loadCount(); if (open) void loadItems(limit); })
      .subscribe();
    return () => { void createClient().removeChannel(channel); };
  }, [userId, loadCount, loadItems, open, limit]);

  useEffect(() => { if (open) void loadItems(limit); }, [open, limit, loadItems]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  async function markAll() {
    const { error } = await createClient().from('notifications').update({ status: 'read' }).eq('receiver_user_id', userId).eq('status', 'unread');
    if (error) { setListError('Could not update. Try again.'); return; }
    await Promise.all([loadCount(), loadItems(limit)]);
  }

  async function openItem(item: Item) {
    if (item.status === 'unread') {
      const { error } = await createClient().from('notifications').update({ status: 'read' }).eq('notification_id', item.notification_id);
      if (!error) void loadCount();
    }
    if (item.related_conversation_id) { setOpen(false); router.push(`${chatPath}?conversation=${encodeURIComponent(item.related_conversation_id)}`); }
    else void loadItems(limit);
  }

  const label = failed ? 'Notifications; unread count unavailable' : `Notifications${unread ? `, ${unread} unread` : ''}`;
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-label={label} aria-haspopup="dialog" aria-expanded={open} title={label}
        className="relative rounded-xl p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100">
        <Bell className="h-4 w-4" />
        {failed ? <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold leading-4 text-white">!</span>
          : unread > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-amber-500 px-1 text-center text-xs font-bold leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div role="dialog" aria-label="Notifications" className="absolute right-0 z-50 mt-2 w-[22rem] max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Notifications</h2>
              {unread > 0 && <button type="button" onClick={() => void markAll()} className="text-xs font-semibold text-[var(--cdm-green)] hover:underline">Mark all read</button>}
            </div>
            <div className="max-h-[26rem] overflow-y-auto">
              {listError && <p role="alert" className="bg-red-50 px-4 py-2 text-xs text-red-700">{listError}</p>}
              {loading && items.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">Loading…</p>
                : items.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">You have no notifications.</p>
                : <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((n) => (
                    <li key={n.notification_id}>
                      <button type="button" onClick={() => void openItem(n)}
                        className={`block w-full border-l-4 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${n.status === 'unread' ? 'border-[var(--cdm-green)] bg-[color-mix(in_srgb,var(--cdm-green)_6%,transparent)]' : 'border-transparent'}`}>
                        <p className={`text-sm text-slate-800 dark:text-slate-100 ${n.status === 'unread' ? 'font-semibold' : ''}`}>{n.message}</p>
                        <time className="mt-0.5 block text-xs text-slate-500" dateTime={n.notification_date}>{new Date(n.notification_date).toLocaleString('en-PH')}</time>
                        {n.status === 'unread' && <span className="sr-only">Unread</span>}
                      </button>
                    </li>
                  ))}
                </ul>}
              {total > items.length && <button type="button" onClick={() => setLimit((l) => l + PAGE)} disabled={loading}
                className="w-full border-t border-slate-100 px-4 py-2.5 text-xs font-semibold text-[var(--cdm-green)] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-800">Show older ({total - items.length} more)</button>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
