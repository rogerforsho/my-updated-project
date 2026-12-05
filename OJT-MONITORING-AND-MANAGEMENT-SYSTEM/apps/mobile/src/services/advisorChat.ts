import { supabase } from '../lib/supabase';
import { postWebBff } from '../lib/webBff';
import { isNetworkAvailable } from '../lib/syncEngine';
import { listChatOutbox, markChatOutboxRejected, removeChatOutboxItem } from '../lib/chatOutbox';
import type { AppResult } from '@ojt/shared';

export interface AdvisorMessage {
  message_id: string;
  client_id?: string | null;
  sender_user_id: string | null;
  content: string;
  kind: 'message' | 'template' | 'broadcast';
  created_at: string;
}

export interface AdvisorThread { has_advisor: boolean; conversation_id: string | null; messages: AdvisorMessage[] }

/** The student's own thread; RLS limits every row to their own conversation. Marks it read. */
export async function loadAdvisorThread(): Promise<AppResult<AdvisorThread>> {
  const link = await supabase.from('advisor_students').select('advisor_user_id').is('ended_at', null).maybeSingle();
  if (link.error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load your advisor chat.' } };
  // RLS lets a student read every thread they ever had. With an advisor, open that advisor's thread only, so a reassigned
  // student never replies into the previous advisor's thread; without one, the newest thread stays readable as history.
  let convQuery = supabase.from('advisor_conversations').select('conversation_id').order('created_at', { ascending: false }).limit(1);
  if (link.data) convQuery = convQuery.eq('advisor_user_id', link.data.advisor_user_id as string);
  const conv = await convQuery.maybeSingle();
  if (conv.error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load your advisor chat.' } };
  const conversationId = (conv.data?.conversation_id as string | undefined) ?? null;
  if (!conversationId) return { data: { has_advisor: !!link.data, conversation_id: null, messages: [] }, error: null };
  const { data, error } = await supabase.from('advisor_messages')
    .select('message_id, client_id, sender_user_id, content, kind, created_at')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(100);
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load your advisor chat.' } };
  void supabase.rpc('mark_advisor_conversation_read', { p_conversation_id: conversationId });
  return { data: { has_advisor: !!link.data, conversation_id: conversationId, messages: (data as AdvisorMessage[]).reverse() }, error: null };
}

export const sendAdvisorMessage = (content: string, clientId: string) =>
  postWebBff<null>('/api/mobile/advisor-chat', { content, client_id: clientId });

const REFUSED = new Set(['VALIDATION_FAILURE', 'FORBIDDEN']);

/** Same rule as the group chat outbox: oldest first, stop at the first retryable failure to keep order. */
let flushing: Promise<void> | null = null;
export function flushAdvisorOutbox(userId: string): Promise<void> {
  if (!flushing) flushing = runFlush(userId).finally(() => { flushing = null; });
  return flushing;
}

async function runFlush(userId: string): Promise<void> {
  if (!(await isNetworkAvailable())) return;
  for (const item of (await listChatOutbox(userId, 'advisor')).filter(i => !i.rejected)) {
    const res = await sendAdvisorMessage(item.content, item.client_id);
    if (!res.error) await removeChatOutboxItem(item.client_id);
    else if (REFUSED.has(res.error.code)) await markChatOutboxRejected(item.client_id, res.error.message);
    else return;
  }
}
