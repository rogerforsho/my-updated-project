'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/src/lib/supabase/client';
import Avatar from '@/src/components/Avatar';
import { useProfilePhotos } from '@/src/components/useProfilePhotos';
import { postGroupChatMessage } from '@/src/services/groupChat';

type Message = { message_id: string; sender_user_id: string; sender_name: string; sender_role: string; content: string; created_at: string };
const PAGE = 100;
const tint = 'bg-[color-mix(in_srgb,var(--cdm-green)_12%,transparent)] text-[var(--cdm-green)]';
const dayKey = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

export default function GroupChatWorkspace({ userId, departments, embedded = false, railHeader }: {
  userId: string; departments: string[]; embedded?: boolean; railHeader?: React.ReactNode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [department, setDepartment] = useState(departments[0]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const photos = useProfilePhotos(supabase, messages.map((message) => message.sender_user_id));

  const load = useCallback(async () => {
    const { data, error: queryError } = await supabase.from('group_chat_messages')
      .select('message_id, sender_user_id, sender_name, sender_role, content, created_at')
      .eq('department', department).order('created_at', { ascending: false }).order('message_id', { ascending: false }).limit(PAGE)
      .abortSignal(AbortSignal.timeout(12000));
    if (queryError) { setError('Could not load the group chat.'); return; }
    setError('');
    setMessages(((data ?? []) as Message[]).reverse());
  }, [department, supabase]);

  useEffect(() => {
    setMessages([]);
    void load();
    const channel = supabase.channel(`group-chat-${department}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_chat_messages', filter: `department=eq.${department}` },
        () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [department, load, supabase]);

  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    setSending(true); setError('');
    const result = await postGroupChatMessage({ department, content });
    if (result.error) setError(result.error.message);
    else { setDraft(''); await load(); }
    setSending(false);
  }

  const shell = (
    <div className="grid min-h-[560px] grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:grid-cols-[300px_1fr]">
      <aside className="flex flex-col border-b border-slate-200 bg-slate-50/60 dark:bg-black/20 md:border-b-0 md:border-r">
        {railHeader ?? <div className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-700">Group chats</div>}
        {railHeader && <p className="px-4 pb-1 pt-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">Group chat</p>}
        {departments.map((item) => (
          <button key={item} type="button" onClick={() => setDepartment(item)} aria-current={item === department}
            className={`flex w-full items-center gap-3 border-l-4 px-4 py-3 text-left transition-colors hover:bg-white dark:hover:bg-white/5 ${item === department ? 'border-[var(--cdm-green)] bg-white' : 'border-transparent'}`}>
            <span aria-hidden className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tint}`}>{item}</span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-800">{item} group</span>
              <span className="block truncate text-xs text-slate-500">Coordinators and students</span>
            </span>
          </button>
        ))}
      </aside>
      <div className="flex min-h-[500px] flex-col">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
          <span aria-hidden className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ${tint}`}>{department}</span>
          <div>
            <h2 className="font-semibold text-slate-800">{department} group</h2>
            <p className="text-xs text-slate-500">Everyone in the department sees these messages: its OJT Coordinators and its OJT students.</p>
          </div>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/60 dark:bg-black/20 p-4" style={{ maxHeight: '60vh' }}>
          {messages.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello to the {department} group.</p> : messages.map((message, index) => {
            const mine = message.sender_user_id === userId;
            const newDay = index === 0 || dayKey(messages[index - 1].created_at) !== dayKey(message.created_at);
            return (
              <div key={message.message_id}>
                {newDay && <div className="mb-3 flex justify-center"><span className="rounded-full bg-slate-200/70 dark:bg-white/10 px-3 py-0.5 text-[11px] font-medium text-slate-600">{dayLabel(message.created_at)}</span></div>}
                <div className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'}`}>
                  {!mine && <Avatar name={message.sender_name} url={photos[message.sender_user_id]} sizeClass="h-8 w-8" textClass="text-xs" tintClass={tint} />}
                  <div className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-sm ${mine ? 'rounded-br-md bg-[var(--cdm-green)] text-white' : 'rounded-bl-md border border-slate-200 bg-white text-slate-800'}`}>
                    {!mine && <p className="mb-0.5 text-xs font-semibold text-[var(--cdm-green)]">{message.sender_name}{message.sender_role === 'Coordinator' ? ' · Coordinator' : ''}</p>}
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    <time className={`mt-1 block text-[11px] ${mine ? 'text-white/70' : 'text-slate-400'}`} dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}</time>
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={bottom} />
        </div>
        {error && <p role="alert" className="border-t border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</p>}
        <form onSubmit={send} className="border-t border-slate-100 p-3">
          <label htmlFor="group-chat-message" className="sr-only">Write a message</label>
          <div className="flex items-end gap-3">
            <textarea id="group-chat-message" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={4000} rows={2}
              placeholder={`Message the ${department} group…`}
              className="min-h-12 flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[var(--cdm-green)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]" />
            <button type="submit" disabled={!draft.trim() || sending}
              className="rounded-xl bg-[var(--cdm-green)] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[var(--cdm-green-light)] disabled:cursor-not-allowed disabled:opacity-50">{sending ? 'Sending…' : 'Send'}</button>
          </div>
        </form>
      </div>
    </div>
  );

  if (embedded) return shell;
  return (
    <section className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Group Chat</h1>
        <p className="mt-1 text-sm text-slate-500">Everyone in the department sees these messages: its OJT Coordinators and its OJT students.</p>
      </header>
      {shell}
    </section>
  );
}
