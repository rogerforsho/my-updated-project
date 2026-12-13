import { SUPERVISOR_REVIEW_REPORT_TYPES } from '@ojt/shared';
import { getTrustedActor } from '@/src/lib/trusted-actor';
import { resolveSupervisor } from '@/src/lib/supervisor-actor';

export interface SupervisorPending { attendance: number; journals: number; messages: number }

/**
 * Pending work for the signed-in Supervisor. Each count uses the same scope as the page it links to
 * (assigned students only; weekly-journal types only), so a badge never disagrees with its list.
 * A failed count reads as 0 (no badge).
 */
export async function getSupervisorPending(): Promise<SupervisorPending & { studentIds: string[] }> {
  const actor = await getTrustedActor();
  const { supabase } = actor;
  const sup = await resolveSupervisor(actor);
  const none = { attendance: 0, journals: 0, messages: 0, studentIds: [] as string[] };
  if (sup.error) return none;

  const { data: assignments } = await supabase.from('student_assignments').select('student_id').eq('supervisor_id', sup.supervisorId);
  const studentIds = [...new Set((assignments ?? []).map((a: { student_id: string }) => a.student_id))];

  const [logs, journals, contacts] = await Promise.all([
    studentIds.length
      ? supabase.from('attendance').select('*', { count: 'exact', head: true }).in('student_id', studentIds).eq('verification_status', 'pending')
      : Promise.resolve({ count: 0 }),
    studentIds.length
      ? supabase.from('reports').select('*', { count: 'exact', head: true }).in('student_id', studentIds).in('report_type', SUPERVISOR_REVIEW_REPORT_TYPES).or('supervisor_decision.is.null,supervisor_decision.not.in.(approved,returned)') // same as the journals page's isDecided
      : Promise.resolve({ count: 0 }),
    supabase.rpc('list_chat_contacts'),
  ]);
  const unread = ((contacts.data ?? []) as { unread_count: number }[]).reduce((s, c) => s + Number(c.unread_count || 0), 0);
  return { attendance: logs.count ?? 0, journals: journals.count ?? 0, messages: unread, studentIds };
}
