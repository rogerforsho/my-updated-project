import Link from 'next/link';
import { SUPERVISOR_REVIEW_REPORT_TYPES } from '@ojt/shared';
import { SUPERVISOR_PAGE } from '@/src/components/supervisor/pageWidth';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/src/lib/supabase/server';
import { listSupervisedTrainees } from '@/src/services/supervisorTrainees';
import { Count, HoursBar, StatusChip } from '@/src/components/supervisor/SupervisorHome';

const fmt = (d: string) => new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });

export default async function SupervisorStudentProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/auth/sign-in');

  // listSupervisedTrainees only returns this Supervisor's own trainees, so any other id is a 404.
  const trainees = await listSupervisedTrainees();
  const t = trainees.data?.find((x) => x.student_id === id);
  if (!t) notFound();

  const [att, rep] = await Promise.all([
    supabase.from('attendance').select('attendance_date, time_in, time_out, late_status, verification_status').eq('student_id', id).order('attendance_date', { ascending: false }).limit(8),
    supabase.from('reports').select('report_type, status, supervisor_decision, submission_date').eq('student_id', id).order('submission_date', { ascending: false }).limit(8),
  ]);
  const logs = att.data ?? [];
  const reports = rep.data ?? [];
  const pendingLogs = logs.filter((l) => l.verification_status === 'pending').length;
  const pendingJournals = reports.filter((r) => (SUPERVISOR_REVIEW_REPORT_TYPES as readonly string[]).some((t) => t.toLowerCase() === String(r.report_type).trim().toLowerCase()) && r.supervisor_decision !== 'approved' && r.supervisor_decision !== 'returned').length;
  const card = 'rounded-[4px] border border-[var(--line)] bg-[var(--surface)]';
  const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]';

  return (
    <div className={SUPERVISOR_PAGE}>
      <nav aria-label="Breadcrumb" className="text-xs text-[var(--text-muted)]"><Link href="/supervisor/students" className="hover:underline">My Students</Link> / {t.full_name}</nav>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div>
          <h1 className="text-lg font-semibold">{t.full_name}</h1>
          <p className="font-mono text-xs text-[var(--text-muted)]">{t.student_number} · {t.course}{t.department ? ` · ${t.department}` : ''}</p>
        </div>
        <StatusChip t={{ graduated: t.graduated, active: t.placement.assignment_status === 'active', stale: t.no_recent_attendance }} />
      </header>

      <section className={`${card} grid gap-4 p-4 text-sm sm:grid-cols-3`} aria-label="Placement and hours">
        <div><p className="text-xs text-[var(--text-muted)]">Company</p><p className="font-medium">{t.placement.company_name || 'Not set'}</p><p className="text-xs text-[var(--text-muted)]">{t.placement.branch_name}</p></div>
        <div><p className="text-xs text-[var(--text-muted)]">Placement</p><p className="font-medium">{fmt(t.placement.start_date)}{t.placement.end_date ? ` to ${fmt(t.placement.end_date)}` : ' onward'}</p>{t.expected_end && <p className="text-xs text-[var(--text-muted)]">Expected completion {fmt(t.expected_end)}</p>}</div>
        <div><p className="mb-1 text-xs text-[var(--text-muted)]">Credited hours</p><HoursBar t={{ done: t.completed_hours, required: t.required_hours }} /></div>
      </section>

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
