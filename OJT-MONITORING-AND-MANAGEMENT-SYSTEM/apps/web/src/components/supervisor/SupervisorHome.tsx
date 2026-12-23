'use client';
import Link from 'next/link';
import { SUPERVISOR_PAGE, SV_BTN, SV_CARD, SV_CHIP, SV_LINK, SV_LINK_CARD, SV_TH } from '@/src/components/supervisor/pageWidth';
import { PageHeader } from '@/src/components/supervisor/PageHeader';
import { useState } from 'react';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';

export interface HomeTrainee {
  id: string; userId: string; name: string; number: string; course: string; company: string; branch: string;
  done: number; required: number; stale: boolean; graduated: boolean; active: boolean;
  pendingLogs: number; pendingJournals: number;
}
export interface HomeUpdate { kind: 'attendance' | 'journal'; studentId: string; text: string; when: string; href: string }
export interface HomeCounts { attendance: number; journals: number; messages: number }
interface Props { trainees: HomeTrainee[]; updates: HomeUpdate[]; counts: HomeCounts; company: string; name: string }

export const pct = (t: Pick<HomeTrainee, 'done' | 'required'>) => Math.min(100, Math.round((t.done / Math.max(1, t.required)) * 100));

export function Count({ n, tone = 'amber' }: { n: number; tone?: 'amber' | 'green' }) {
  if (n <= 0) return <span className="tabular-nums text-[var(--text-muted)]">0</span>;
  return <span aria-label={`${n} pending`} className={`inline-flex min-w-[22px] justify-center rounded-full px-2 py-0.5 text-xs font-bold tabular-nums text-white ${tone === 'amber' ? 'bg-amber-700' : 'bg-[var(--cdm-green)]'}`}>{n > 99 ? '99+' : n}</span>;
}

export function HoursBar({ t }: { t: Pick<HomeTrainee, 'done' | 'required'> }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-[var(--surface-muted)]"><div className="h-full rounded-full bg-[var(--cdm-green)]" style={{ width: `${pct(t)}%` }} /></div>
      <span className="text-xs tabular-nums text-[var(--text-muted)]">{Math.round(t.done)}/{t.required} h</span>
    </div>
  );
}

export function StatusChip({ t }: { t: Pick<HomeTrainee, 'graduated' | 'active' | 'stale'> }) {
  const [label, cls, dot] = t.graduated ? ['Completed', 'text-slate-600 border-slate-300', 'bg-slate-400']
    : !t.active ? ['Not active', 'text-slate-600 border-slate-300', 'bg-slate-400']
    : t.stale ? ['No log in 7 days', 'text-red-700 border-red-200 bg-red-50 dark:bg-red-950/30 dark:text-red-300 dark:border-red-900', 'bg-red-600']
    : ['On track', 'text-emerald-800 border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900', 'bg-emerald-600'];
  return <span className={`${SV_CHIP} ${cls}`}><span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />{label}</span>;
}

function Profile({ t, updates, photo }: { t: HomeTrainee; updates: HomeUpdate[]; photo?: string | null }) {
  const mine = updates.filter((u) => u.studentId === t.id).slice(0, 6);
  return (
    <div className="space-y-5 text-sm">
      <div className="flex items-start gap-3">
        <Avatar name={t.name} url={photo} sizeClass="h-12 w-12" textClass="text-lg" tintClass={STUDENT_AVATAR_TINT} />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-bold tracking-[-0.01em]"><Link href={`/supervisor/students/${t.id}`} className="hover:underline">{t.name}</Link></h2>
          <p className="font-mono text-xs text-[var(--text-muted)]">{t.number} · {t.course}</p>
          <div className="mt-1.5"><StatusChip t={t} /></div>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
        <div><dt className="text-[var(--text-muted)]">Company</dt><dd className="font-semibold">{t.company || 'Not set'}</dd></div>
        <div><dt className="text-[var(--text-muted)]">Branch</dt><dd className="font-semibold">{t.branch || 'Not set'}</dd></div>
        <div className="col-span-2"><dt className="mb-1 text-[var(--text-muted)]">Credited hours</dt><dd><HoursBar t={t} /></dd></div>
      </dl>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Link href="/supervisor/attendance" className="flex items-center justify-between rounded-xl bg-[var(--surface-muted)] px-3 py-2.5 font-semibold transition-colors hover:bg-[var(--line)]">Logs to verify <Count n={t.pendingLogs} /></Link>
        <Link href="/supervisor/reports" className="flex items-center justify-between rounded-xl bg-[var(--surface-muted)] px-3 py-2.5 font-semibold transition-colors hover:bg-[var(--line)]">Journals to review <Count n={t.pendingJournals} /></Link>
      </div>
      <div>
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Latest updates</h3>
        {mine.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Nothing waiting from this student.</p> : (
          <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {mine.map((u, i) => <li key={i}><Link href={u.href} className="flex justify-between gap-3 py-2 text-xs hover:underline"><span>{u.text}</span><span className="shrink-0 text-[var(--text-muted)]">{u.when}</span></Link></li>)}
          </ul>
        )}
      </div>
      <Link href={`/supervisor/students/${t.id}`} className={`${SV_BTN} w-full`}>Open full profile <span aria-hidden="true">→</span></Link>
    </div>
  );
}

function greeting() {
  const h = Number(new Date().toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Manila' }));
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function SupervisorHome({ trainees, updates, counts, company, name }: Props) {
  const [sel, setSel] = useState<string | null>(trainees[0]?.id ?? null);
  const t = trainees.find((x) => x.id === sel) ?? null;
  const photos = useStudentPhotos(trainees.map((x) => x.userId));
  const queue = [
    { href: '/supervisor/attendance', label: 'Attendance logs', todo: 'to verify', go: 'Verify logs', n: counts.attendance, tone: 'amber' as const },
    { href: '/supervisor/reports', label: 'Weekly journals', todo: 'to review', go: 'Review journals', n: counts.journals, tone: 'amber' as const },
    { href: '/supervisor/messages', label: 'Messages', todo: 'unread', go: 'Open messages', n: counts.messages, tone: 'green' as const },
  ];
  const waiting = counts.attendance + counts.journals + counts.messages;
  return (
    <div className={SUPERVISOR_PAGE}>
      <PageHeader eyebrow={company ? `Supervisor · ${company}` : 'Supervisor'} title={`${greeting()}, ${name.split(' ')[0]}`}>
        {waiting === 0 ? 'You are all caught up. Nothing is waiting for you today.' : 'Here is what is waiting for you today. Start with the cards below.'}
      </PageHeader>

      <section aria-label="Work queue" className="grid gap-3 sm:grid-cols-3">
        {queue.map((q) => (
          <Link key={q.href} href={q.href} className={`${SV_LINK_CARD} group flex flex-col p-5`}>
            <span className="flex items-center gap-2 text-xs font-bold text-[var(--cdm-olive)]">
              <span className={`h-2 w-2 rounded-full ${q.n > 0 ? (q.tone === 'amber' ? 'bg-amber-600' : 'bg-[var(--cdm-green)]') : 'bg-[var(--line)]'}`} aria-hidden="true" />{q.label}
            </span>
            <span className="mt-3 flex items-baseline gap-2">
              <span className={`text-4xl font-extrabold tracking-[-0.04em] tabular-nums ${q.n > 0 ? 'text-[var(--foreground)]' : 'text-[var(--text-muted)]'}`}>{q.n > 99 ? '99+' : q.n}</span>
              <span className="text-sm text-[var(--text-muted)]">{q.todo}</span>
            </span>
            <span className={`mt-4 text-xs ${SV_LINK}`}>{q.n > 0 ? q.go : 'All caught up'} <span aria-hidden="true" className="inline-block transition-transform group-hover:translate-x-0.5">→</span></span>
          </Link>
        ))}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={`${SV_CARD} overflow-hidden`} aria-labelledby="roster-title">
          <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
            <h2 id="roster-title" className="text-sm font-bold">Your students <span className="font-normal text-[var(--text-muted)]">({trainees.length})</span></h2>
            <Link href="/supervisor/students" className={`text-xs ${SV_LINK} hover:underline`}>See all students →</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead className="bg-[var(--surface-muted)]"><tr><th className={SV_TH}>Student</th><th className={SV_TH}>Company</th><th className={SV_TH}>Credited hours</th><th className={SV_TH}>Waiting</th><th className={SV_TH}>Status</th></tr></thead>
              <tbody className="divide-y divide-[var(--line)]">
                {trainees.length === 0 && <tr><td colSpan={5} className="p-6 text-[var(--text-muted)]">No students are assigned to you yet. Your OJT Coordinator assigns them once their requirements are verified.</td></tr>}
                {trainees.map((x) => (
                  <tr key={x.id} onClick={() => setSel(x.id)} className={`cursor-pointer transition-colors hover:bg-[var(--surface-muted)] ${x.id === sel ? 'bg-[var(--surface-muted)] shadow-[inset_3px_0_0_var(--cdm-green)]' : ''}`}>
                    <td className="px-4 py-3">
                      <button type="button" aria-pressed={x.id === sel} onClick={() => setSel(x.id)} className="text-left">
                        <span className="flex items-center gap-3">
                          <Avatar name={x.name} url={photos[x.userId]} sizeClass="h-9 w-9" textClass="text-xs" tintClass={STUDENT_AVATAR_TINT} />
                          <span><span className="block font-semibold">{x.name}</span><span className="block font-mono text-xs text-[var(--text-muted)]">{x.number}</span></span>
                        </span>
                      </button>
                    </td>
                    <td className="px-4 py-3 text-xs">{x.company}</td>
                    <td className="px-4 py-3"><HoursBar t={x} /></td>
                    <td className="px-4 py-3 text-xs">{x.pendingLogs + x.pendingJournals > 0 ? <Count n={x.pendingLogs + x.pendingJournals} /> : <span className="text-[var(--text-muted)]">Nothing</span>}</td>
                    <td className="px-4 py-3"><StatusChip t={x} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside className={`${SV_CARD} p-5 lg:sticky lg:top-4`} aria-label="Student profile">
          {t ? <Profile t={t} updates={updates} photo={photos[t.userId]} /> : <p className="text-sm text-[var(--text-muted)]">Select a student to see their profile.</p>}
        </aside>
      </div>
    </div>
  );
}
