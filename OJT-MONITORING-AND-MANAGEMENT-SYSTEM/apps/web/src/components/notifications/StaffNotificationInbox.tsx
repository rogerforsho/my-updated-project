import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/src/lib/supabase/server';
import { Bell } from '@/src/components/ui/Icons';
import { MarkAllReadButton, MarkReadCard } from '@/src/components/notifications/StaffNotificationActions';

const PAGE_SIZE = 50;

export default async function StaffNotificationInbox({ role, page = 1 }: { role: 'Coordinator' | 'Supervisor'; page?: number }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/sign-in');
  const requestedPage = Number.isInteger(page) && page > 0 ? page : 1;
  const range = (value: number) => [(value - 1) * PAGE_SIZE, value * PAGE_SIZE - 1] as const;
  let [start, end] = range(requestedPage);
  let result = await supabase.from('notifications')
    .select('notification_id, message, notification_date, status, related_conversation_id', { count: 'exact' })
    .eq('receiver_user_id', user.id).order('notification_date', { ascending: false }).range(start, end)
    .abortSignal(AbortSignal.timeout(12000));
  if (result.error) return <section className="mx-auto w-full max-w-4xl rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-6 lg:p-8" role="alert">
    <h1 className="text-lg font-semibold text-red-900">Notifications unavailable</h1>
    <p className="mt-1 text-sm text-red-800">We could not load your notifications. Refresh the page to try again.</p>
  </section>;
  const count = result.count ?? 0;
  const lastPage = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, lastPage);
  if (currentPage !== requestedPage) {
    [start, end] = range(currentPage);
    result = await supabase.from('notifications')
      .select('notification_id, message, notification_date, status, related_conversation_id', { count: 'exact' })
      .eq('receiver_user_id', user.id).order('notification_date', { ascending: false }).range(start, end)
      .abortSignal(AbortSignal.timeout(12000));
  }
  if (result.error) return <section className="mx-auto w-full max-w-4xl rounded-2xl border border-red-200 bg-red-50 p-4 sm:p-6 lg:p-8" role="alert">
    <h1 className="text-lg font-semibold text-red-900">Notifications unavailable</h1>
    <p className="mt-1 text-sm text-red-800">We could not load your notifications. Refresh the page to try again.</p>
  </section>;
  const notifications = result.data ?? [];
  const { count: unreadCount } = await supabase.from('notifications').select('notification_id', { count: 'exact', head: true })
    .eq('receiver_user_id', user.id).eq('status', 'unread').abortSignal(AbortSignal.timeout(12000));
  const chatPath = role === 'Coordinator' ? '/coordinator/messages' : '/supervisor/messages';

  return <section className="mx-auto w-full max-w-4xl p-4 sm:p-6 lg:p-8 space-y-5">
    <header className="flex items-start justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Notifications</h1><p className="mt-1 text-sm text-slate-500">System updates for your account. Chat alerts open the related conversation.</p></div>
      {(unreadCount ?? 0) > 0 && <MarkAllReadButton userId={user.id} />}</header>
    {notifications.length === 0 ? <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-[0_4px_6px_-1px_rgba(0,0,0,0.05)]">
        <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-100 text-slate-300"><Bell className="h-10 w-10" /></span>
        <p className="text-sm font-medium text-slate-500">You have no notifications.</p>
      </div> :
      <div className="space-y-3">{notifications.map((notification) => {
        const content = <div className={`rounded-xl border bg-white p-4 ${notification.status === 'unread' ? 'border-l-4 border-l-teal-600' : 'border-slate-200'}`}>
          <p className={`text-sm text-slate-800 ${notification.status === 'unread' ? 'font-semibold' : ''}`}>{notification.message}</p>
          <time className="mt-1 block text-xs text-slate-500" dateTime={notification.notification_date}>{new Date(notification.notification_date).toLocaleString()}</time>
          {notification.status === 'unread' && <span className="sr-only">Unread</span>}
        </div>;
        return notification.related_conversation_id ? <Link key={notification.notification_id} href={`${chatPath}?conversation=${notification.related_conversation_id}`} className="block rounded-xl outline-none focus:ring-2 focus:ring-[var(--cdm-green)]">{content}</Link> : notification.status === 'unread' ? <MarkReadCard key={notification.notification_id} notificationId={notification.notification_id}>{content}</MarkReadCard> : <div key={notification.notification_id}>{content}</div>;
      })}</div>}
    {count > PAGE_SIZE && <nav aria-label="Notification pages" className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3">
      {currentPage > 1 ? <Link className="text-sm font-medium text-[var(--cdm-green)] hover:underline" href={`?page=${currentPage - 1}`}>Previous</Link> : <span />}
      <span className="text-xs text-slate-500">Page {currentPage} of {lastPage} · {count} notifications</span>
      {currentPage < lastPage ? <Link className="text-sm font-medium text-[var(--cdm-green)] hover:underline" href={`?page=${currentPage + 1}`}>Next</Link> : <span />}
    </nav>}
  </section>;
}
