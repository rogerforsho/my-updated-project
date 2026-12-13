'use client';
import Link from 'next/link';
import { SUPERVISOR_PAGE } from '@/src/components/supervisor/pageWidth';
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
const card = 'rounded-[4px] border border-[var(--line)] bg-[var(--surface)]';
const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]';

export function Count({ n, tone = 'amber' }: { n: number; tone?: 'amber' | 'green' }) {
  if (n <= 0) return <span className="tabular-nums text-[var(--text-muted)]">0</span>;
  return <span aria-label={`${n} pending`} className={`inline-flex min-w-[22px] justify-center rounded-[3px] px-1.5 py-0.5 text-xs font-bold tabular-nums text-white ${tone === 'amber' ? 'bg-amber-700' : 'bg-[var(--cdm-green)]'}`}>{n > 99 ? '99+' : n}</span>;
}

export function HoursBar({ t }: { t: Pick<HomeTrainee, 'done' | 'required'> }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-[2px] bg-slate-200 dark:bg-slate-700"><div className="h-full bg-[var(--cdm-green)]" style={{ width: `${pct(t)}%` }} /></div>
      <span className="text-xs tabular-nums text-[var(--text-muted)]">{Math.round(t.done)}/{t.required} h</span>
    </div>
  );
}

export function StatusChip({ t }: { t: Pick<HomeTrainee, 'graduated' | 'active' | 'stale'> }) {
  const [label, cls] = t.graduated ? ['Completed', 'text-slate-600 border-slate-300']
    : !t.active ? ['Not active', 'text-slate-600 border-slate-300']
    : t.stale ? ['No log in 7 days', 'text-red-700 border-red-300 bg-red-50 dark:bg-red-950/30 dark:text-red-300']
    : ['On track', 'text-emerald-800 border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:text-emerald-300'];
  return <span className={`inline-block whitespace-nowrap rounded-[3px] border px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>{label}</span>;
}

function Profile({ t, updates, photo }: { t: HomeTrainee; updates: HomeUpdate[]; photo?: string | null }) {
  const mine = updates.filter((u) => u.studentId === t.id).slice(0, 6);
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-start gap-3">
        <Avatar name={t.name} url={photo} sizeClass="h-12 w-12" textClass="text-lg" tintClass={STUDENT_AVATAR_TINT} />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold"><Link href={`/supervisor/students/${t.id}`} className="hover:underline">{t.name}</Link></h2>
          <p className="font-mono text-xs text-[var(--text-muted)]">{t.number} · {t.course}</p>
        </div>
        <StatusChip t={t} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <div><dt className="text-[var(--text-muted)]">Company</dt><dd className="font-medium">{t.company || 'Not set'}</dd></div>
        <div><dt className="text-[var(--text-muted)]">Branch</dt><dd className="font-medium">{t.branch || 'Not set'}</dd></div>
        <div className="col-span-2"><dt className="mb-1 text-[var(--text-muted)]">Credited hours</dt><dd><HoursBar t={t} /></dd></div>
      </dl>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <Link href="/supervisor/attendance" className={`${card} p-2.5 hover:bg-[var(--surface-muted)]`}>Logs to verify <span className="float-right"><Count n={t.pendingLogs} /></span></Link>
        <Link href="/supervisor/reports" className={`${card} p-2.5 hover:bg-[var(--surface-muted)]`}>Journals to review <span className="float-right"><Count n={t.pendingJournals} /></span></Link>
      </div>
      <div>
        <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">Latest updates</h3>
        {mine.length === 0 ? <p className="text-xs text-[var(--text-muted)]">Nothing waiting from this student.</p> : (
          <ul className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {mine.map((u, i) => <li key={i}><Link href={u.href} className="flex justify-between gap-3 py-2 text-xs hover:bg-[var(--surface-muted)]"><span>{u.text}</span><span className="shrink-0 text-[var(--text-muted)]">{u.when}</span></Link></li>)}
          </ul>
        )}
      </div>
      <Link href={`/supervisor/students/${t.id}`} className="inline-block rounded-[4px] bg-[var(--cdm-green)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--cdm-green-light)]">Open full profile</Link>
    </div>
  );
}

export default function SupervisorHome({ trainees, updates, counts, company, name }: Props) {
  const [sel, setSel] = useState<string | null>(trainees[0]?.id ?? null);
  const t = trainees.find((x) => x.id === sel) ?? null;
  const photos = useStudentPhotos(trainees.map((x) => x.userId));
  const queue = [
    { href: '/supervisor/attendance', label: 'Attendance logs to verify', n: counts.attendance, tone: 'amber' as const },
    { href: '/supervisor/reports', label: 'Weekly journals to review', n: counts.journals, tone: 'amber' as const },
    { href: '/supervisor/messages', label: 'Unread messages', n: counts.messages, tone: 'green' as const },
  ];
  return (
    <div className={SUPERVISOR_PAGE}>
      <header className="border-b border-[var(--line)] pb-3">
        <h1 className="text-xl font-semibold">Supervisor overview</h1>
        <p className="text-xs text-[var(--text-muted)]">{name} · {company}</p>
      </header>

      <section aria-label="Work queue" className={`${card} grid divide-y divide-[var(--line)] sm:grid-cols-3 sm:divide-x sm:divide-y-0`}>
        {queue.map((q) => (
          <Link key={q.href} href={q.href} className="flex items-center justify-between px-4 py-3 text-sm hover:bg-[var(--surface-muted)]">
            <span>{q.label}</span><Count n={q.n} tone={q.tone} />
          </Link>
        ))}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={`${card} overflow-x-auto`} aria-label="Student roster">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-[var(--surface-muted)]"><tr><th className={th}>Student</th><th className={th}>Company</th><th className={th}>Credited hours</th><th className={th}>Pending</th><th className={th}>Status</th></tr></thead>
            <tbody className="divide-y divide-[var(--line)]">
              {trainees.length === 0 && <tr><td colSpan={5} className="p-4 text-[var(--text-muted)]">No students are assigned to you yet.</td></tr>}
              {trainees.map((x) => (
                <tr key={x.id} className={`hover:bg-[var(--surface-muted)] ${x.id === sel ? 'bg-emerald-50/70 dark:bg-emerald-950/20' : ''}`}>
                  <td className="px-3 py-2">
                    <button type="button" aria-pressed={x.id === sel} onClick={() => setSel(x.id)} className="text-left">
                      <span className="flex items-center gap-2.5">
                        <Avatar name={x.name} url={photos[x.userId]} sizeClass="h-8 w-8" textClass="text-xs" tintClass={STUDENT_AVATAR_TINT} />
                        <span><span className="block font-medium">{x.name}</span><span className="block font-mono text-xs text-[var(--text-muted)]">{x.number}</span></span>
                      </span>
                    </button>
                  </td>
                  <td className="px-3 py-2 text-xs">{x.company}</td>
                  <td className="px-3 py-2"><HoursBar t={x} /></td>
                  <td className="px-3 py-2 text-xs">{x.pendingLogs + x.pendingJournals > 0 ? <Count n={x.pendingLogs + x.pendingJournals} /> : <span className="text-[var(--text-muted)]">None</span>}</td>
                  <td className="px-3 py-2"><StatusChip t={x} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <aside className={`${card} p-4 lg:sticky lg:top-4`} aria-label="Student profile">
          {t ? <Profile t={t} updates={updates} photo={photos[t.userId]} /> : <p className="text-sm text-[var(--text-muted)]">Select a student to see their profile.</p>}
        </aside>
      </div>
    </div>
  );
}
