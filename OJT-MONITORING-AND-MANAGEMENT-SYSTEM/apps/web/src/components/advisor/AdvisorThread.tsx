'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import { ADVISOR_MESSAGE_TEMPLATES } from '@ojt/shared';
import { listAdvisorThread, sendAdvisorMessage, type AdvisorChatMessage } from '@/src/services/advisorChat';

const POLL_MS = 15_000;

/** Thread state for one advisee: load and poll, send, retry-safe. The student reads and replies in the mobile app. */
export function useAdvisorThread(studentId: string | null, onRead?: () => void) {
  const [messages, setMessages] = useState<AdvisorChatMessage[]>([]);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<'message' | 'template'>('message');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const clientId = useRef<string>('');

  const load = useCallback(async (quiet: boolean) => {
    if (!studentId) return;
    if (!quiet) setLoading(true);
    const result = await listAdvisorThread(studentId);
    setLoading(false);
    if (result.error) { if (!quiet) setError(result.error.message); return; }
    setMessages(result.data ?? []);
    onRead?.();
  }, [studentId, onRead]);

  useEffect(() => {
    if (!studentId) return;
    setMessages([]); setText(''); setKind('message'); setError('');
    load(false);
    const timer = setInterval(() => load(true), POLL_MS);
    return () => clearInterval(timer);
  }, [studentId, load]);

  async function send() {
    if (!studentId || !text.trim() || sending) return;
    setSending(true); setError('');
    // A retry after a failed send reuses the id, so the message is never posted twice.
    clientId.current ||= crypto.randomUUID();
    const result = await sendAdvisorMessage(studentId, text, kind, clientId.current);
    setSending(false);
    if (result.error) { setError(result.error.message); return; }
    clientId.current = '';
    setText(''); setKind('message');
    load(true);
  }

  const applyTemplate = (t: string) => { setText(t); setKind('template'); clientId.current = ''; };
  const edit = (value: string) => { setText(value); if (!value) setKind('message'); clientId.current = ''; };

  return { messages, text, loading, sending, error, send, applyTemplate, edit };
}

type Thread = ReturnType<typeof useAdvisorThread>;

export function ThreadMessages({ thread }: { thread: Thread }) {
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [thread.messages.length]);
  const { messages, loading, error } = thread;
  return (
    <>
      {error && <div className="mb-3"><Alert type="error" message={error} /></div>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading conversation…</p>
      ) : messages.length === 0 ? (
        <p className="text-sm text-slate-500">No messages yet. Say hello, or pick a quick reminder below.</p>
      ) : (
        <ul className="space-y-2" aria-live="polite">
          {messages.map(m => (
            <li key={m.message_id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words ${m.mine ? 'bg-[var(--cdm-green)] text-white' : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'}`}>
                {m.kind === 'broadcast' && <p className="mb-0.5 text-[10px] font-bold uppercase tracking-wide opacity-70">Announcement</p>}
                {m.content}
                <p className={`mt-1 text-[10px] ${m.mine ? 'text-white/70' : 'text-slate-500'}`}>{new Date(m.created_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}</p>
              </div>
            </li>
          ))}
          <div ref={endRef} />
        </ul>
      )}
    </>
  );
}

export function ThreadComposer({ thread }: { thread: Thread }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" aria-label="Quick reminders">
        {ADVISOR_MESSAGE_TEMPLATES.map(t => (
          <button key={t.id} type="button" onClick={() => thread.applyTemplate(t.text)}
            className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700">
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex items-end gap-2">
        <textarea
          aria-label="Message" value={thread.text} maxLength={4000} rows={2}
          onChange={e => thread.edit(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); thread.send(); } }}
          placeholder="Write a message…"
          className="flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--cdm-green)] dark:bg-slate-900 dark:border-slate-700"
        />
        <Button onClick={thread.send} loading={thread.sending} disabled={!thread.text.trim()}>Send</Button>
      </div>
    </div>
  );
}

/** The thread as a column: scrolling messages above, composer pinned below. Used by the split inbox. */
export default function AdvisorThread({ studentId, onRead }: { studentId: string; onRead?: () => void }) {
  const thread = useAdvisorThread(studentId, onRead);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-5"><ThreadMessages thread={thread} /></div>
      <div className="border-t border-slate-100 p-3 dark:border-slate-800"><ThreadComposer thread={thread} /></div>
    </div>
  );
}
