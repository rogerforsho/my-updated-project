import { createClient } from '@/src/lib/supabase/server';

export interface SupervisorPending { attendance: number; journals: number; messages: number }

/** Pending work for the signed-in Supervisor. RLS limits every count to their own trainees and chats; a failed count reads as 0 (no badge). */
export async function getSupervisorPending(): Promise<SupervisorPending> {
  const supabase = await createClient();
  const [logs, journals, contacts] = await Promise.all([
    supabase.from('attendance').select('*', { count: 'exact', head: true }).eq('verification_status', 'pending'),
    supabase.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'submitted'),
    supabase.rpc('list_chat_contacts'),
  ]);
  const unread = ((contacts.data ?? []) as { unread_count: number }[]).reduce((s, c) => s + Number(c.unread_count || 0), 0);
  return { attendance: logs.count ?? 0, journals: journals.count ?? 0, messages: unread };
}
