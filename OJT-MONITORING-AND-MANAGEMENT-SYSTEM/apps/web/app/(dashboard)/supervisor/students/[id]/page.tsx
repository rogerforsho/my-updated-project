import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { SUPERVISOR_REVIEW_REPORT_TYPES } from '@ojt/shared';
import { createClient } from '@/src/lib/supabase/server';
import { getSupervisedStudentProfile } from '@/src/services/supervisorTrainees';
import { Count, HoursBar, StatusChip } from '@/src/components/supervisor/SupervisorHome';
import StudentAvatar from '@/src/components/supervisor/studentPhotos';
import { SUPERVISOR_PAGE } from '@/src/components/supervisor/pageWidth';

const fmt = (d: string) => new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
const DAY = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // practicum_schedules.work_days: 1=Mon ... 6=Sat
const yearLabel = (n: number | null) => (n == null ? null : `${n}${n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'} year`);

export default async function SupervisorStudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/sign-in');

  // The service only returns this Supervisor's own students, so any other id is a 404.
  const profile = await getSupervisedStudentProfile(id);
  if (!profile.data) notFound();
  const { trainee: t, email, year_level, section, work_days, daily_hours, last_attendance, final_evaluation } = profile.data;

  const [att, rep] = await Promise.all([
    supabase.from('attendance').select('attendance_date, time_in, time_out, late_status, verification_status').eq('student_id', id).order('attendance_date', { ascending: false }).limit(8),
    supabase.from('reports').select('report_type, status, supervisor_decision, submission_date').eq('student_id', id).order('submission_date', { ascending: false }).limit(8),
  ]);
  const logs = att.data ?? [];
  const reports = rep.data ?? [];
  const pendingLogs = logs.filter((l) => l.verification_status === 'pending').length;
  const pendingJournals = reports.filter((r) => (SUPERVISOR_REVIEW_REPORT_TYPES as readonly string[]).some((x) => x.toLowerCase() === String(r.report_type).trim().toLowerCase()) && r.supervisor_decision !== 'approved' && r.supervisor_decision !== 'returned').length;
  const hoursDone = t.completed_hours >= t.required_hours;
  const card = 'rounded-[4px] border border-[var(--line)] bg-[var(--surface)]';
  const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]';
  const label = 'text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]';
  const program = [t.course, yearLabel(year_level), section ? `Section ${section}` : null].filter(Boolean).join(' · ');

  return (
    <div className={SUPERVISOR_PAGE}>
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-muted)]"><Link href="/supervisor/students" className="hover:underline">My Students</Link> / {t.full_name}</nav>

      <header className={`${card} flex flex-wrap items-center gap-4 p-4`}>
        <StudentAvatar userId={t.user_id} name={t.full_name} sizeClass="h-16 w-16" textClass="text-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">{t.full_name}</h1>
          <p className="font-mono text-xs text-[var(--text-muted)]">{t.student_number}</p>
          <p className="mt-0.5 text-sm">{program}{t.department ? ` · ${t.department}` : ''}</p>
        </div>
        <StatusChip t={{ graduated: t.graduated, active: t.placement.assignment_status === 'active', stale: t.no_recent_attendance }} />
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <section className={`${card} space-y-3 p-4 text-sm`} aria-label="Contact">
          <h2 className="text-sm font-semibold">Contact</h2>
          <div><p className={label}>School email</p>{email ? <a href={`mailto:${email}`} className="break-all underline">{email}</a> : <p className="text-[var(--text-muted)]">Not on file</p>}</div>
        </section>

        <section className={`${card} space-y-3 p-4 text-sm`} aria-label="Placement">
          <h2 className="text-sm font-semibold">Placement</h2>
          <div><p className={label}>Company</p><p className="font-medium">{t.placement.company_name || 'Not set'}</p><p className="text-xs text-[var(--text-muted)]">{t.placement.branch_name}{t.placement.branch_address ? `, ${t.placement.branch_address}` : ''}</p></div>
          <div><p className={label}>Period</p><p>{fmt(t.placement.start_date)}{t.placement.end_date ? ` to ${fmt(t.placement.end_date)}` : ' onward'}</p>{t.expected_end && <p className="text-xs text-[var(--text-muted)]">Expected completion {fmt(t.expected_end)}</p>}</div>
          <div><p className={label}>Schedule</p>{work_days?.length ? <p>{work_days.map((d) => DAY[d]).join(', ')}{daily_hours ? ` · ${daily_hours} h a day` : ''}</p> : <p className="text-[var(--text-muted)]">No approved schedule yet</p>}</div>
        </section>

        <section className={`${card} space-y-3 p-4 text-sm`} aria-label="Progress">
          <h2 className="text-sm font-semibold">Progress</h2>
          <div><p className={`${label} mb-1`}>Credited hours</p><HoursBar t={{ done: t.completed_hours, required: t.required_hours }} />{!hoursDone && <p className="mt-1 text-xs text-[var(--text-muted)]">{Math.round((t.required_hours - t.completed_hours) * 100) / 100} h left</p>}</div>
          <div><p className={label}>Last attendance</p><p>{last_attendance ? fmt(last_attendance) : 'None recorded'}</p></div>
          <div><p className={label}>Final evaluation</p>
            {final_evaluation
              ? <p>{final_evaluation.score != null ? `${final_evaluation.score}%` : 'Filed'} · {fmt(final_evaluation.date)}</p>
              : hoursDone ? <Link href="/supervisor/evaluations" className="underline">Ready to evaluate</Link> : <p className="text-[var(--text-muted)]">Due once the hours are complete</p>}
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={`${card} overflow-x-auto`} aria-label="Recent attendance">
          <h2 className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2 text-sm font-semibold">Recent attendance <Link href="/supervisor/attendance" className="text-xs font-normal">To verify <Count n={pendingLogs} /></Link></h2>
          <table className="w-full text-sm"><thead><tr><th className={th}>Date</th><th className={th}>Punctuality</th><th className={th}>Review</th></tr></thead>
            <tbody className="divide-y divide-[var(--line)]">
              {logs.length === 0 && <tr><td colSpan={3} className="p-3 text-[var(--text-muted)]">No attendance recorded yet.</td></tr>}
              {logs.map((l, i) => <tr key={i}><td className="px-3 py-2">{fmt(l.attendance_date as string)}</td><td className="px-3 py-2 text-xs capitalize">{String(l.late_status ?? '').replace(/_/g, ' ')}</td><td className="px-3 py-2 text-xs capitalize">{String(l.verification_status ?? '').replace(/_/g, ' ')}</td></tr>)}
            </tbody></table>
        </section>
        <section className={`${card} overflow-x-auto`} aria-label="Recent reports">
          <h2 className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2 text-sm font-semibold">Journals and reports <Link href="/supervisor/reports" className="text-xs font-normal">To review <Count n={pendingJournals} /></Link></h2>
          <table className="w-full text-sm"><thead><tr><th className={th}>Report</th><th className={th}>Submitted</th><th className={th}>Status</th></tr></thead>
            <tbody className="divide-y divide-[var(--line)]">
              {reports.length === 0 && <tr><td colSpan={3} className="p-3 text-[var(--text-muted)]">No reports submitted yet.</td></tr>}
              {reports.map((r, i) => <tr key={i}><td className="px-3 py-2">{r.report_type}</td><td className="px-3 py-2 text-xs">{fmt(r.submission_date as string)}</td><td className="px-3 py-2 text-xs capitalize">{String(r.status).replace(/_/g, ' ')}</td></tr>)}
            </tbody></table>
        </section>
      </div>
    </div>
  );
}
