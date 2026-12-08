'use client';

import { useMemo, useState } from 'react';
import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { Users } from '@/src/components/ui/Icons';
import Avatar from '@/src/components/Avatar';
import type { AdvisorConversationItem } from '@/src/services/advisorChat';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' });

export function Initials({ name, url, className = 'h-10 w-10 text-sm' }: { name: string; url?: string | null; className?: string }) {
  if (url) return <Avatar name={name} url={url} sizeClass={className.split(' ').filter((c) => c.startsWith('h-') || c.startsWith('w-')).join(' ')} />;
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--cdm-green)_14%,white)] font-semibold text-[var(--cdm-green)] dark:bg-slate-800 dark:text-[var(--cdm-green-light)] ${className}`}>
      {initials(name)}
    </span>
  );
}

/** Searchable list of the Advisor's advisee conversations with an All/Unread toggle. */
export default function AdvisorInbox({ items, loading, selectedId, onSelect, unreadOnly, onUnreadOnly, photos = {} }: {
  items: AdvisorConversationItem[]; loading: boolean; selectedId: string | null; photos?: Record<string, string | null>;
  onSelect: (item: AdvisorConversationItem) => void; unreadOnly: boolean; onUnreadOnly: (v: boolean) => void;
}) {
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(i => (!unreadOnly || i.unread) && (!needle || i.full_name.toLowerCase().includes(needle) || i.student_number.toLowerCase().includes(needle)));
  }, [items, q, unreadOnly]);

  return (
    <>
      <div className="flex items-center gap-3 p-4">
        <input type="search" aria-label="Search advisees" value={q} onChange={e => setQ(e.target.value)} placeholder="Search advisees..."
          className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--cdm-green)] dark:bg-slate-900 dark:border-slate-700" />
        <div role="group" aria-label="Show conversations" className="flex shrink-0 rounded-full bg-slate-100 p-1 text-sm dark:bg-slate-800">
          {([false, true] as const).map(u => (
            <button key={String(u)} type="button" aria-pressed={unreadOnly === u} onClick={() => onUnreadOnly(u)}
              className={`rounded-full px-3.5 py-1 font-medium transition-colors ${unreadOnly === u ? 'bg-[var(--cdm-green)] text-white' : 'text-slate-600 dark:text-slate-300'}`}>
              {u ? 'Unread' : 'All'}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? <RowsLoading label="Loading messages" /> : shown.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400">
            <Users className="mb-3 h-9 w-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm">{items.length === 0 ? 'No advisees assigned to you yet.' : 'No conversations match.'}</p>
          </div>
        ) : shown.map(i => (
          <button key={i.student_id} type="button" onClick={() => onSelect(i)} aria-current={i.student_id === selectedId}
            className={`flex w-full items-center gap-3 border-t border-slate-100 px-4 py-3 text-left transition-colors dark:border-slate-800 ${i.student_id === selectedId ? 'bg-[color-mix(in_srgb,var(--cdm-green)_8%,white)] dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}>
            <Initials name={i.full_name} url={photos[i.user_id]} className="h-11 w-11 text-base" />
            <span className="min-w-0 flex-1">
              <span className={`block truncate text-sm ${i.unread ? 'font-bold' : 'font-medium'} text-slate-900 dark:text-white`}>{i.full_name}</span>
              <span className="block truncate text-xs text-slate-500">{i.last_message ?? 'No messages yet'}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
              {i.unread && <span className="h-2.5 w-2.5 rounded-full bg-[var(--cdm-green)]" aria-label="Unread reply" />}
              {i.last_at && shortDate(i.last_at)}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
