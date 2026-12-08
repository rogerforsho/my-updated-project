'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import ChatWorkspace from '@/src/components/chat/ChatWorkspace';
import GroupChatWorkspace from '@/src/components/chat/GroupChatWorkspace';

type Mode = 'supervisors' | 'group';

/** One Chat page for the Coordinator: Supervisor Chats (private) and the department Group Chat share a single rail. */
export default function CoordinatorChatHub({ userId, departments, videoCalls = false }: { userId: string; departments: string[]; videoCalls?: boolean }) {
  const params = useSearchParams();
  const canGroup = departments.length > 0;
  const [mode, setMode] = useState<Mode>(canGroup && params.get('view') === 'group' && !params.get('conversation') ? 'group' : 'supervisors');

  const tab = (value: Mode, label: string) => (
    <button key={value} type="button" role="tab" aria-selected={mode === value} onClick={() => setMode(value)}
      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${mode === value ? 'bg-[var(--cdm-green)] text-white shadow-sm' : 'text-slate-600 hover:bg-white dark:hover:bg-white/10'}`}>{label}</button>
  );
  const switcher = canGroup ? (
    <div role="tablist" aria-label="Chat type" className="m-3 flex gap-1 rounded-xl bg-slate-100 p-1">
      {tab('supervisors', 'Supervisor Chats')}{tab('group', 'Group Chat')}
    </div>
  ) : undefined;

  return (
    <section className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Chat</h1>
        <p className="mt-1 text-sm text-slate-500">Private conversations with company supervisors, and the group chat shared with your department.</p>
      </header>
      {mode === 'group' && canGroup
        ? <GroupChatWorkspace embedded railHeader={switcher} userId={userId} departments={departments} />
        : <ChatWorkspace embedded railHeader={switcher} userId={userId} role="Coordinator" videoCalls={videoCalls} />}
    </section>
  );
}
