'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/src/lib/supabase/client';
import Avatar from '@/src/components/Avatar';
import { useProfilePhotos } from '@/src/components/useProfilePhotos';
import { SearchableSelect } from '@/src/components/ui/SearchableSelect';
import { FilePicker } from '@/src/components/ui/FilePicker';
import VideoCallPanel from '@/src/components/chat/VideoCallPanel';
import { createChatAttachmentUpload, finalizeChatAttachment, getChatAttachmentUrl } from '@/src/services/chatAttachments';

type Contact = {
  counterpart_user_id: string;
  counterpart_name: string;
  counterpart_role: string;
  conversation_id: string | null;
  unread_count: number;
  is_eligible: boolean;
};
type Message = {
  message_id: string; conversation_id: string; sender_user_id: string; content: string; created_at: string;
  attachment_name: string | null; attachment_path: string | null; tagged_student_label: string | null;
};
type TaggableStudent = { tag_student_id: string; tag_student_name: string; tag_student_number: string };
const MESSAGE_COLUMNS = 'message_id, conversation_id, sender_user_id, content, created_at, attachment_path, attachment_name, tagged_student_label';
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MESSAGE_PAGE_SIZE = 50;

export default function ChatWorkspace({ userId, role, embedded = false, railHeader, videoCalls = false }: { userId: string; role: 'Coordinator' | 'Supervisor'; embedded?: boolean; railHeader?: React.ReactNode; videoCalls?: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const searchParams = useSearchParams();
  const requestedConversation = searchParams.get('conversation');
  const answerCallId = searchParams.get('answer');
  const [contacts, setContacts] = useState<Contact[]>([]);
  const photos = useProfilePhotos(supabase, contacts.map((contact) => contact.counterpart_user_id));
  const [activeContactId, setActiveContactId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [taggable, setTaggable] = useState<TaggableStudent[]>([]);
  const [tagStudentId, setTagStudentId] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  // Supervisor list: last message per conversation, read from the same table the thread uses (no new function or column).
  const [previews, setPreviews] = useState<Record<string, { text: string; at: string; mine: boolean }>>({});

  const refreshContacts = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc('list_chat_contacts').abortSignal(AbortSignal.timeout(12000));
    if (rpcError) { setError('Messages are unavailable right now.'); return; }
    const items = (data ?? []) as Contact[];
    setContacts(items);
    if (requestedConversation) {
      const requested = items.find((item) => item.conversation_id === requestedConversation);
      const selectedId = requested?.counterpart_user_id ?? items[0]?.counterpart_user_id ?? null;
      setActiveContactId((current) => current && items.some((item) => item.counterpart_user_id === current) && !requested
        ? current
        : selectedId);
    } else {
      setActiveContactId((current) => current && items.some((item) => item.counterpart_user_id === current)
        ? current
        : items[0]?.counterpart_user_id ?? null);
    }
    setLoading(false);
  }, [requestedConversation, supabase]);

  const activeContact = contacts.find((contact) => contact.counterpart_user_id === activeContactId) ?? null;
  const conversationId = activeContact?.conversation_id ?? null;

  const refreshMessages = useCallback(async (id: string) => {
    const { data, error: queryError } = await supabase.from('chat_messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', id).order('created_at', { ascending: false }).order('message_id', { ascending: false }).limit(MESSAGE_PAGE_SIZE)
      .abortSignal(AbortSignal.timeout(12000));
    if (queryError) { setError('Could not load this conversation.'); return; }
    const newest = ((data ?? []) as Message[]).reverse();
    setHasOlderMessages(newest.length === MESSAGE_PAGE_SIZE);
    setMessages((current) => {
      const merged = new Map([...current, ...newest].map((message) => [message.message_id, message]));
      return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.message_id.localeCompare(b.message_id));
    });
    const { error: readError } = await supabase.rpc('mark_chat_read', { p_conversation_id: id }).abortSignal(AbortSignal.timeout(12000));
    if (readError) setError('Messages loaded, but their read status could not be updated. Please retry by reopening the conversation.');
    await refreshContacts();
  }, [refreshContacts, supabase]);

  const loadOlderMessages = useCallback(async () => {
    if (!conversationId || !messages.length || loadingOlder || !hasOlderMessages) return;
    setLoadingOlder(true);
    const oldest = messages[0];
    const { data, error: queryError } = await supabase.from('chat_messages')
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', conversationId)
      .or(`created_at.lt.${oldest.created_at},and(created_at.eq.${oldest.created_at},message_id.lt.${oldest.message_id})`)
      .order('created_at', { ascending: false }).order('message_id', { ascending: false }).limit(MESSAGE_PAGE_SIZE)
      .abortSignal(AbortSignal.timeout(12000));
    if (queryError) setError('Could not load older messages. Please try again.');
    else {
      const older = ((data ?? []) as Message[]).reverse();
      setHasOlderMessages(older.length === MESSAGE_PAGE_SIZE);
      setMessages((current) => [...older, ...current]);
    }
    setLoadingOlder(false);
  }, [conversationId, hasOlderMessages, loadingOlder, messages, supabase]);

  useEffect(() => { void refreshContacts(); }, [refreshContacts]);

  const activeEligible = activeContact?.is_eligible ?? false;
  useEffect(() => {
    setTagStudentId('');
    setAttachment(null);
    if (!activeContactId || !activeEligible) { setTaggable([]); return; }
    let current = true;
    void supabase.rpc('list_chat_taggable_students', { p_counterpart_user_id: activeContactId }).then(({ data }) => {
      if (current) setTaggable((data ?? []) as TaggableStudent[]);
    });
    return () => { current = false; };
  }, [activeContactId, activeEligible, supabase]);

  async function openAttachment(messageId: string) {
    setError('');
    const result = await getChatAttachmentUrl(messageId);
    if (result.error || !result.data) setError(result.error?.message ?? 'The attachment could not be opened.');
    else window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  useEffect(() => {
    const channel = supabase.channel(`chat-contact-alerts-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `receiver_user_id=eq.${userId}` },
        () => { void refreshContacts(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [refreshContacts, supabase, userId]);

  useEffect(() => {
    if (!conversationId) { setMessages([]); setHasOlderMessages(false); return; }
    setMessages([]);
    setHasOlderMessages(false);
    void refreshMessages(conversationId);
    const channel = supabase.channel(`chat-${conversationId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversationId}` },
        () => { void refreshMessages(conversationId); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [conversationId, refreshMessages, supabase]);

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!activeContact || (!content && !attachment) || content.length > 4000 || sending) return;
    setSending(true); setError('');
    let attached: { path: string; name: string } | null = null;
    if (attachment) {
      const slot = await createChatAttachmentUpload({ file_name: attachment.name, file_size: attachment.size });
      if (slot.error || !slot.data) { setError(slot.error?.message ?? 'Could not prepare the upload.'); setSending(false); return; }
      const { error: uploadError } = await supabase.storage.from('private-documents').uploadToSignedUrl(slot.data.pendingPath, slot.data.token, attachment);
      if (uploadError) { setError('The file could not be uploaded. Please try again.'); setSending(false); return; }
      const finalized = await finalizeChatAttachment({ pendingPath: slot.data.pendingPath, file_name: attachment.name });
      if (finalized.error || !finalized.data) { setError(finalized.error?.message ?? 'The file could not be checked.'); setSending(false); return; }
      attached = finalized.data;
    }
    const { error: sendError } = await supabase.rpc('send_chat_message', {
      p_counterpart_user_id: activeContact.counterpart_user_id,
      p_content: content,
      p_attachment_path: attached?.path ?? null,
      p_attachment_name: attached?.name ?? null,
      p_tagged_student_id: tagStudentId || null,
    }).abortSignal(AbortSignal.timeout(12000));
    if (sendError) {
      setError(sendError.code === '42501' ? 'This conversation is archived, or the tagged student is not part of this placement.' : 'Your message could not be sent. Please try again.');
    } else {
      setDraft('');
      setAttachment(null);
      setTagStudentId('');
      await refreshContacts();
    }
    setSending(false);
  }

  const dayKey = (iso: string) => new Date(iso).toDateString();
  const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const contactKey = contacts.map((c) => `${c.conversation_id}:${c.unread_count}`).join('|');
  useEffect(() => {
    if (role !== 'Supervisor') return;
    const ids = contacts.map((c) => c.conversation_id).filter((id): id is string => !!id);
    if (ids.length === 0) return;
    let live = true;
    // shortcut: newest 200 messages across the list; a conversation quiet for longer than that shows no preview. Revisit if lists get busy.
    void supabase.from('chat_messages').select('conversation_id, content, created_at, attachment_name, sender_user_id')
      .in('conversation_id', ids).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => {
        if (!live || !data) return;
        const next: Record<string, { text: string; at: string; mine: boolean }> = {};
        for (const m of data as { conversation_id: string; content: string; created_at: string; attachment_name: string | null; sender_user_id: string }[]) {
          if (!next[m.conversation_id]) next[m.conversation_id] = { text: m.content || (m.attachment_name ? `Attachment: ${m.attachment_name}` : ''), at: m.created_at, mine: m.sender_user_id === userId };
        }
        setPreviews(next);
      });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, contactKey, messages.length, supabase, userId]);
  const shortTime = (iso: string) => {
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
  };
  const tint = 'bg-[color-mix(in_srgb,var(--cdm-green)_12%,transparent)] text-[var(--cdm-green)]';
  // Supervisors see conversations with unread messages first (stable for the rest); Coordinators keep the server order.
  const orderedContacts = role === 'Supervisor'
    ? [...contacts].sort((a, b) => Number(Number(b.unread_count) > 0) - Number(Number(a.unread_count) > 0))
    : contacts;

  const shell = (
    <div className={`grid min-h-[560px] grid-cols-1 overflow-hidden border border-slate-200 bg-white md:grid-cols-[300px_1fr] ${role === 'Supervisor' ? 'rounded-[4px]' : 'rounded-2xl shadow-sm'}`}>
      <aside className="flex flex-col border-b border-slate-200 bg-slate-50/60 dark:bg-black/20 md:border-b-0 md:border-r">
        {railHeader ?? <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-700">Conversations</div>}
        {railHeader && <p className="px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">Supervisor chats</p>}
        <div className="flex-1 overflow-y-auto">
          {loading ? <p className="p-4 text-sm text-slate-500">Loading contacts…</p> : contacts.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No eligible counterparts yet. Contacts appear when there is an active shared placement.</p>
          ) : orderedContacts.map((contact) => {
            const active = activeContactId === contact.counterpart_user_id;
            return (
              <button key={contact.counterpart_user_id} type="button" onClick={() => setActiveContactId(contact.counterpart_user_id)} aria-current={active}
                className={`flex w-full items-center gap-3 border-l-4 px-4 py-3 text-left transition-colors hover:bg-white dark:hover:bg-white/5 ${active ? 'border-[var(--cdm-green)] bg-white' : 'border-transparent'}`}>
                <Avatar name={contact.counterpart_name} url={photos[contact.counterpart_user_id]} tintClass={tint} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-800">{contact.counterpart_name}</span>
                  <span className="block truncate text-xs text-slate-500">{(() => {
                    const pv = role === 'Supervisor' && contact.conversation_id ? previews[contact.conversation_id] : undefined;
                    return pv?.text ? `${pv.mine ? 'You: ' : ''}${pv.text}` : `${contact.counterpart_role}${contact.conversation_id && !contact.is_eligible ? ' · Archived' : ''}`;
                  })()}</span>
                </span>
                {role === 'Supervisor' && contact.conversation_id && previews[contact.conversation_id] && <span className="shrink-0 self-start pt-0.5 text-[11px] text-slate-400">{shortTime(previews[contact.conversation_id].at)}</span>}
                {Number(contact.unread_count) > 0 && <span aria-label={`${contact.unread_count} unread`} className={`px-2 py-0.5 text-xs font-semibold text-white ${role === 'Supervisor' ? 'rounded-[3px] bg-slate-700' : 'rounded-full bg-[var(--cdm-green)]'}`}>{contact.unread_count}</span>}
              </button>
            );
          })}
        </div>
      </aside>
      <div className="flex min-h-[500px] flex-col">
        {activeContact ? <>
          <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
            <Avatar name={activeContact.counterpart_name} url={photos[activeContact.counterpart_user_id]} tintClass={tint} />
            <div>
              <h2 className="font-semibold text-slate-800">{activeContact.counterpart_name}</h2>
              <p className="text-xs text-slate-500">{activeContact.is_eligible ? 'Active placement · messaging available' : 'Archived history · read only'}</p>
            </div>
          </div>
          {videoCalls && <VideoCallPanel supabase={supabase} userId={userId} conversationId={conversationId} counterpartUserId={activeContact.counterpart_user_id} counterpartPhotoUrl={photos[activeContact.counterpart_user_id]}
            counterpartName={activeContact.counterpart_name} counterpartRole={activeContact.counterpart_role} eligible={activeContact.is_eligible}
            answerCallId={answerCallId} onChanged={() => void refreshContacts()} compact={role === 'Supervisor'} />}
          <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 dark:bg-black/20 p-4" style={{ maxHeight: '60vh' }}>
            {hasOlderMessages && <div className="text-center"><button type="button" onClick={() => void loadOlderMessages()} disabled={loadingOlder} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 disabled:opacity-50">{loadingOlder ? 'Loading…' : 'Load older messages'}</button></div>}
            {messages.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No messages yet. Send a message to start this conversation.</p> : messages.map((message, index) => {
              const mine = message.sender_user_id === userId;
              const newDay = index === 0 || dayKey(messages[index - 1].created_at) !== dayKey(message.created_at);
              return <div key={message.message_id}>
                {newDay && <div className="mb-3 flex justify-center"><span className="rounded-full bg-slate-200/70 dark:bg-white/10 px-3 py-0.5 text-[11px] font-medium text-slate-600">{dayLabel(message.created_at)}</span></div>}
                <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${mine ? 'rounded-br-md bg-[var(--cdm-green)] text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-800'}`}>
                    {message.tagged_student_label && <p className={`mb-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium ${mine ? 'bg-white/20 text-white' : tint}`}>Re: {message.tagged_student_label}</p>}
                    {message.content && <p className="whitespace-pre-wrap break-words">{message.content}</p>}
                    {message.attachment_name && <button type="button" onClick={() => void openAttachment(message.message_id)}
                      className={`mt-1 block max-w-full truncate rounded-lg border px-2.5 py-1 text-left text-xs font-medium underline ${mine ? 'border-white/40 text-white hover:bg-white/10' : 'border-slate-200 text-[var(--cdm-green)] hover:bg-slate-50'}`}>
                      {message.attachment_name}</button>}
                    <time className={`mt-1 block text-[11px] ${mine ? 'text-white/70' : 'text-slate-400'}`} dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</time>
                  </div>
                </div>
              </div>;
            })}
          </div>
          {activeContact.is_eligible ? <form onSubmit={sendMessage} className="border-t border-slate-100 p-3">
            <label htmlFor="chat-message" className="sr-only">Write a message</label>
            <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
              {taggable.length > 0 && <div className="w-56">
                <SearchableSelect aria-label="Tag student" clearable placeholder="Tag a student (optional)" searchPlaceholder="Search students…"
                  value={tagStudentId} onChange={setTagStudentId}
                  options={taggable.map((student) => ({ value: student.tag_student_id, label: student.tag_student_name, sublabel: student.tag_student_number }))} />
              </div>}
              <FilePicker label="Attach" accept=".pdf,.docx,.doc,.jpg,.jpeg,.png" file={attachment}
                onPick={(picked, input) => {
                  if (picked && picked.size > MAX_ATTACHMENT_BYTES) { setError('Select a file smaller than 10 MB.'); input.value = ''; return; }
                  setError(''); setAttachment(picked); input.value = '';
                }} />
              {attachment && <button type="button" onClick={() => setAttachment(null)} className="font-medium text-slate-500 underline">Remove</button>}
            </div>
            <div className="flex items-end gap-3">
              <textarea id="chat-message" value={draft} onChange={(event) => setDraft(event.target.value.slice(0, 4000))}
                maxLength={4000} rows={2} placeholder="Write a message…" className="min-h-12 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[var(--cdm-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]" />
              <button type="submit" disabled={(!draft.trim() && !attachment) || sending} className="rounded-xl bg-[var(--cdm-green)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--cdm-green-light)] disabled:cursor-not-allowed disabled:opacity-50">{sending ? 'Sending…' : 'Send'}</button>
            </div>
            <div className="mt-1 flex justify-between text-xs text-slate-400"><span>Messages cannot be edited or deleted.</span><span>{draft.length}/4000</span></div>
          </form> : <div className="border-t border-slate-100 bg-amber-50 px-4 py-3 text-sm text-amber-900">This conversation is read-only until an active shared placement resumes.</div>}
        </> : <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-500">Choose an eligible contact to view the conversation.</div>}
        {error && <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
      </div>
    </div>
  );

  if (embedded) return shell;
  return (
    <section className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8 space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Messages</h1>
        <p className="mt-1 text-sm text-slate-500">Private conversations with {role === 'Coordinator' ? 'eligible company supervisors' : 'eligible OJT Coordinator'}.</p>
      </header>
      {shell}
    </section>
  );
}
