'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Drawer from '@/src/components/ui/Drawer';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import { ADVISOR_MESSAGE_TEMPLATES } from '@ojt/shared';
import { listAdvisorThread, sendAdvisorMessage, type AdvisorChatMessage } from '@/src/services/advisorChat';

const POLL_MS = 15_000;

/** 1-on-1 slide-over chat with one advisee. The student reads and replies in the mobile app. */
export default function AdvisorChatDrawer({ studentId, studentName, onClose, onRead }: {
  studentId: string | null; studentName: string; onClose: () => void; onRead?: () => void;
}) {
  const [messages, setMessages] = useState<AdvisorChatMessage[]>([]);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<'message' | 'template'>('message');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);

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

  return (
    <Drawer title={`Message ${studentName}`} open={!!studentId} onClose={onClose}
      footer={(
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5" aria-label="Quick reminders">
            {ADVISOR_MESSAGE_TEMPLATES.map(t => (
              <button key={t.id} type="button"
                onClick={() => { setText(t.text); setKind('template'); clientId.current = ''; }}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700">
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex items-end gap-2">
            <textarea
              aria-label="Message" value={text} maxLength={4000} rows={2}
              onChange={e => { setText(e.target.value); if (!e.target.value) setKind('message'); clientId.current = ''; }}
              onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }}
              placeholder="Write a message…"
              className="flex-1 resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--cdm-green)] dark:bg-slate-900 dark:border-slate-700"
            />
            <Button onClick={send} loading={sending} disabled={!text.trim()}>Send</Button>
          </div>
        </div>
      )}
    >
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
    </Drawer>
  );
}
