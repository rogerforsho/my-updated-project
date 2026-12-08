'use server';

import { getAdvisor } from '@/src/lib/actor';
import { advisorOwnsStudent } from '@/src/lib/advisor-actor';
import { getServiceClient } from '@/src/lib/supabase/service';
import { authActionLimit } from '@/src/services/auth/internal';
import type { AppResult } from '@ojt/shared';

export interface AdvisorChatMessage {
  message_id: string;
  content: string;
  kind: 'message' | 'template' | 'broadcast';
  created_at: string;
  mine: boolean;
}

export interface AdvisorConversationItem {
  student_id: string;
  /** The student's account id, used to look up their Profile Photo. */
  user_id: string;
  full_name: string;
  student_number: string;
  last_message: string | null;
  last_at: string | null;
  unread: boolean;
}

const denied = { code: 'FORBIDDEN' as const, message: 'Access denied.' };
const failed = (message: string) => ({ code: 'SERVER_FAILURE' as const, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ['message', 'template', 'broadcast'];

/** The last 100 messages with one advisee. Opening the thread marks it read for the Advisor. */
export async function listAdvisorThread(studentId: string): Promise<AppResult<AdvisorChatMessage[]>> {
  const { supabase, user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };
  if (!UUID.test(studentId) || !(await advisorOwnsStudent(supabase, user.id, studentId))) return { data: null, error: denied };

  const { data: conversation, error } = await supabase.from('advisor_conversations')
    .select('conversation_id').eq('advisor_user_id', user.id).eq('student_id', studentId).maybeSingle();
  if (error) return { data: null, error: failed('The conversation could not be loaded.') };
  if (!conversation) return { data: [], error: null };

  const { data: rows, error: messageError } = await supabase.from('advisor_messages')
    .select('message_id, content, kind, created_at, sender_user_id')
    .eq('conversation_id', conversation.conversation_id).order('created_at', { ascending: false }).limit(100);
  if (messageError) return { data: null, error: failed('The conversation could not be loaded.') };
  await supabase.rpc('mark_advisor_conversation_read', { p_conversation_id: conversation.conversation_id });
  const messages = (rows ?? []).reverse().map(r => ({
    message_id: r.message_id as string, content: r.content as string, kind: r.kind as AdvisorChatMessage['kind'],
    created_at: r.created_at as string, mine: r.sender_user_id === user.id,
  }));
  return { data: messages, error: null };
}

/** Sends one message to one advisee. clientId makes a retry safe: the same id never posts twice. */
export async function sendAdvisorMessage(
  studentId: string, content: string, kind: AdvisorChatMessage['kind'] = 'message', clientId?: string,
): Promise<AppResult<{ message_id: string }>> {
  const { supabase, user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };
  const text = (content ?? '').trim();
  if (!UUID.test(studentId) || !text || text.length > 4000 || !KINDS.includes(kind) || kind === 'broadcast' || (clientId && !UUID.test(clientId)))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Write a message of up to 4000 characters.' } };
  if (!(await advisorOwnsStudent(supabase, user.id, studentId))) return { data: null, error: denied };
  const limited = await authActionLimit('advisor_message', user.id, 60, 600, 'user');
  if (limited) return { data: null, error: limited };

  const { data, error } = await getServiceClient().rpc('post_advisor_message', {
    p_sender: user.id, p_student_id: studentId, p_content: text, p_kind: kind, p_client_id: clientId ?? null,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row) return { data: null, error: failed('The message could not be sent.') };
  return { data: { message_id: row.message_id as string }, error: null };
}

/** One announcement to every active advisee. Returns how many students it reached. */
export async function broadcastToAdvisees(content: string, clientId?: string): Promise<AppResult<{ sent: number }>> {
  const { user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };
  const text = (content ?? '').trim();
  if (!text || text.length > 4000 || (clientId && !UUID.test(clientId)))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Write an announcement of up to 4000 characters.' } };
  // A broadcast fans out to every advisee, so it is limited much harder than single messages.
  const limited = await authActionLimit('advisor_broadcast', user.id, 10, 3600, 'user');
  if (limited) return { data: null, error: limited };

  const { data, error } = await getServiceClient().rpc('broadcast_advisor_message', {
    p_sender: user.id, p_content: text, p_client_id: clientId ?? null,
  });
  if (error) return { data: null, error: failed('The announcement could not be sent.') };
  return { data: { sent: Number(data) || 0 }, error: null };
}

/** Every advisee with the latest message and whether the Advisor has unread replies. */
export async function listAdvisorConversations(): Promise<AppResult<AdvisorConversationItem[]>> {
  const { supabase, user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };

  const [students, conversations] = await Promise.all([
    supabase.from('students').select('student_id, user_id, student_number, users!inner(full_name, account_status)').eq('users.account_status', 'active'),
    supabase.from('advisor_conversations').select('conversation_id, student_id, advisor_last_read_at').eq('advisor_user_id', user.id),
  ]);
  if (students.error || conversations.error) return { data: null, error: failed('Your messages could not be loaded.') };

  const convIds = (conversations.data ?? []).map(c => c.conversation_id as string);
  const { data: recent, error } = convIds.length
    ? await supabase.from('advisor_messages').select('conversation_id, content, created_at, sender_user_id')
      .in('conversation_id', convIds).order('created_at', { ascending: false }).limit(500)
    : { data: [], error: null };
  if (error) return { data: null, error: failed('Your messages could not be loaded.') };

  const byStudent = new Map((conversations.data ?? []).map(c => [c.student_id as string, c]));
  const items = (students.data ?? []).map((s: any): AdvisorConversationItem => {
    const conv = byStudent.get(s.student_id);
    const msgs = conv ? (recent ?? []).filter(m => m.conversation_id === conv.conversation_id) : [];
    const last = msgs[0];
    const unread = !!conv && msgs.some(m => m.sender_user_id !== user.id && (!conv.advisor_last_read_at || m.created_at > conv.advisor_last_read_at));
    const owner = Array.isArray(s.users) ? s.users[0] : s.users;
    return { student_id: s.student_id, user_id: s.user_id, full_name: owner?.full_name ?? '', student_number: s.student_number, last_message: last?.content ?? null, last_at: last?.created_at ?? null, unread };
  });
  // Unread first, then most recent conversation, then A-Z.
  items.sort((a, b) => Number(b.unread) - Number(a.unread) || (b.last_at ?? '').localeCompare(a.last_at ?? '') || a.full_name.localeCompare(b.full_name));
  return { data: items, error: null };
}
