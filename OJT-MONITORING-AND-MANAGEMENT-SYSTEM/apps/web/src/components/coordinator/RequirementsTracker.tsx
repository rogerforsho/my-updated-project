'use client';

import { useEffect, useMemo, useState } from 'react';
import Button from '@/src/components/ui/Button';
import Modal from '@/src/components/ui/Modal';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { AlertTriangle, CheckCircle2, GraduationCap, Hourglass, Search } from '@/src/components/ui/Icons';
import { reviewReport, sendRequirementReminder, type GatewayComplianceSummary, type StudentGatewayStatus } from '@/src/services/reports';
import { getSignedDocumentUrl } from '@/src/services/storage';
import { programForCourse, STUDENT_REGISTRATION_COURSES, type RequirementState } from '@ojt/shared';

type Tab = 'needs_review' | 'incomplete' | 'cleared' | 'all';

// One tab per student, never overlapping: waiting on the Coordinator first, then cleared, then the rest.
const tabOf = (s: StudentGatewayStatus): Exclude<Tab, 'all'> => s.awaiting_review > 0 ? 'needs_review' : s.is_cleared ? 'cleared' : 'incomplete';
const SHORT = ['Resume', 'Placement', 'Endorsement', 'Waiver'];

const PILL: Record<RequirementState, { icon: string; label: string; cls: string }> = {
  approved: { icon: '✓', label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold' },
  for_review: { icon: '…', label: 'For review', cls: 'bg-amber-50 text-amber-800 border-amber-300 font-semibold' },
  rejected: { icon: '✕', label: 'Rejected', cls: 'bg-rose-50 text-rose-700 border-rose-200 font-semibold' },
  pending: { icon: '○', label: 'Pending', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
  locked: { icon: '○', label: 'Locked until the earlier steps are approved', cls: 'bg-slate-50 text-slate-400 border-slate-200' },
};

const when = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

export default function RequirementsTracker({ data, loading, onChanged, onNotice }: {
  data: GatewayComplianceSummary | null;
  loading: boolean;
  /** Reload the summary after a decision. */
  onChanged: () => Promise<void> | void;
  onNotice: (message: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('needs_review');
  const [search, setSearch] = useState('');
  const [program, setProgram] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  useEffect(() => { setPage(1); }, [tab, search, program]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [remarks, setRemarks] = useState('');
  const [reminding, setReminding] = useState<string | null>(null);

  // Only programs this Coordinator can see: the data is already limited by their grant.
  const programOptions = useMemo(() => STUDENT_REGISTRATION_COURSES.filter(p => (data?.students ?? []).some(s => programForCourse(s.course) === p)), [data]);

  const scoped = useMemo(() => (data?.students ?? []).filter(s => {
    const q = search.trim().toLowerCase();
    if (q && !s.full_name.toLowerCase().includes(q) && !s.student_number.toLowerCase().includes(q)) return false;
    return program === 'all' || programForCourse(s.course) === program;
  }), [data, search, program]);
  const counts = useMemo(() => ({
    needs_review: scoped.filter(s => tabOf(s) === 'needs_review').length,
    incomplete: scoped.filter(s => tabOf(s) === 'incomplete').length,
    cleared: scoped.filter(s => tabOf(s) === 'cleared').length,
    all: scoped.length,
  }), [scoped]);
  const shown = useMemo(() => scoped.filter(s => tab === 'all' || tabOf(s) === tab), [scoped, tab]);
  const photos = useStudentPhotos(shown.slice((page - 1) * pageSize, page * pageSize).map(s => s.user_id));
  const open = data?.students.find(s => s.student_id === openId) ?? null;

  async function openFile(filePath: string) {
    const result = await getSignedDocumentUrl(filePath, 120);
    if (result.error || !result.data?.signedUrl) { setError(result.error?.message || 'Failed to generate the document link.'); return; }
    window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function decide(reportId: string, status: 'approved' | 'rejected') {
    if (status === 'rejected' && !remarks.trim()) { setError('Add a remark so the student knows what to fix.'); return; }
    setBusy(reportId);
    setError('');
    const result = await reviewReport(reportId, status, status === 'rejected' ? remarks : '');
    setBusy(null);
    if (result.error) { setError(result.error.message); return; }
    setRejecting(null);
    setRemarks('');
    onNotice(`Document ${status}.`);
    await onChanged();
  }

  async function remind(student: StudentGatewayStatus) {
    setReminding(student.student_id);
    const result = await sendRequirementReminder(student.user_id, student.missing_documents);
    setReminding(null);
    if (result.error) { setError(result.error.message); return; }
    onNotice(`Reminder sent to ${student.full_name}.`);
    await onChanged();
  }

  const TABS: Array<{ key: Tab; label: string }> = [
    { key: 'needs_review', label: 'Needs Review' },
    { key: 'incomplete', label: 'Incomplete' },
    { key: 'cleared', label: 'Cleared (4/4)' },
    { key: 'all', label: 'All Students' },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl self-start w-fit" role="tablist" aria-label="Requirement status">
          {TABS.map(t => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${tab === t.key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>
              {t.label}
              <span className={`px-1.5 py-0.5 rounded-full text-xs font-black ${t.key === 'needs_review' && counts.needs_review > 0 ? 'bg-rose-500 text-white' : 'bg-slate-200 text-slate-700'}`}>{counts[t.key]}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or student number..." aria-label="Search students"
              className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--cdm-green)]" />
            <Search className="absolute left-3 top-2.5 text-slate-400 w-4 h-4 shrink-0" aria-hidden="true" />
          </div>
          <select value={program} onChange={e => setProgram(e.target.value)} aria-label="Filter by program"
            className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-[var(--cdm-green)] cursor-pointer">
            <option value="all">All Programs</option>
            {programOptions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      {error && !open && <p className="text-sm text-rose-700 font-semibold" role="alert">{error}</p>}

      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex flex-col items-center py-20 text-slate-400">
          <div className="w-8 h-8 border-3 border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-sm font-semibold text-slate-700">Loading student requirements...</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex flex-col items-center py-20 text-slate-400">
          <GraduationCap className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-700">{tab === 'needs_review' ? 'Nothing is waiting for your review' : 'No students match this filter'}</p>
          <p className="text-xs text-slate-400 mt-1">Try another tab or clear your search.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {shown.slice((page - 1) * pageSize, page * pageSize).map(student => {
            const approved = student.requirement_steps.filter(s => s.state === 'approved').length;
            const waiting = student.awaiting_review > 0;
            return (
              <article key={student.student_id} className={`bg-white rounded-2xl border shadow-sm p-4 flex flex-col gap-3 ${waiting ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200/80'}`}>
                <div className="flex items-start justify-between gap-3">
                  <Avatar name={student.full_name} url={photos[student.user_id]} sizeClass="h-10 w-10" textClass="text-base" tintClass={STUDENT_AVATAR_TINT} />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-bold text-slate-900 truncate">{student.full_name}</h3>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">{student.student_number} • {programForCourse(student.course) ?? student.course} (Yr {student.year_level})</p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{student.target_company ? `Company: ${student.target_company}` : 'Company: not chosen yet'}</p>
                  </div>
                  <span className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-black border ${student.is_cleared ? 'bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] text-[var(--cdm-green)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                    {student.is_cleared && approved < 4 ? 'Cleared' : `${approved}/4 Approved`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {student.requirement_steps.map((step, i) => (
                    <span key={step.id} title={`${step.name}: ${PILL[step.state].label}`} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs border ${PILL[step.state].cls}`}>
                      <span aria-hidden="true">{PILL[step.state].icon}</span>{i + 1}. {SHORT[i]}
                    </span>
                  ))}
                  {student.extra_reviews.length > 0 && <span className="inline-flex items-center px-2 py-0.5 rounded text-xs border bg-amber-50 text-amber-800 border-amber-300 font-semibold">… Earlier file ({student.extra_reviews.length})</span>}
                </div>
                <div className="flex items-center justify-end gap-2">
                  {tabOf(student) === 'incomplete' && student.missing_documents.length > 0 && (<>
                    <span className="text-xs text-slate-500">{student.last_reminded_at ? `Last reminded ${new Date(student.last_reminded_at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' })}` : 'Never reminded'}</span>
                    <button onClick={() => remind(student)} disabled={reminding === student.student_id}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 cursor-pointer disabled:opacity-50">
                      {reminding === student.student_id ? 'Sending...' : 'Remind'}
                    </button></>
                  )}
                  <Button size="sm" variant={waiting ? 'primary' : 'outline'} onClick={() => { setOpenId(student.student_id); setError(''); setRejecting(null); setRemarks(''); }}>
                    {waiting ? <Hourglass className="w-4 h-4" aria-hidden="true" /> : null}Review Documents
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <div className="px-1"><PagerBar page={page} totalPages={Math.max(1, Math.ceil(shown.length / pageSize))} total={shown.length} setPage={setPage} pageSize={pageSize} setPageSize={n => { changePageSize(n); setPage(1); }} /></div>

      <Modal title={`Requirements: ${open?.full_name ?? 'Student'}`} open={!!open} onClose={() => setOpenId(null)} size="xl"
        footer={<div className="flex items-center justify-between w-full">
          {open?.is_cleared
            ? <span className="inline-flex items-center gap-1.5 text-xs text-emerald-700 font-semibold"><CheckCircle2 className="w-4 h-4" aria-hidden="true" />Cleared for OJT placement</span>
            : <span className="inline-flex items-center gap-1.5 text-xs text-amber-800 font-semibold"><AlertTriangle className="w-4 h-4" aria-hidden="true" />Not cleared yet: all 4 documents must be approved</span>}
          <Button variant="ghost" onClick={() => setOpenId(null)}>Close</Button>
        </div>}>
        {open && (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">{open.student_number} • {open.course} • {open.email}</p>
            {error && <p className="text-sm text-rose-700 font-semibold" role="alert">{error}</p>}
            {open.placement && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs text-slate-700">
                <p className="font-bold uppercase tracking-wider text-sky-900">Placement Form details</p>
                <p className="mt-1">{open.placement.company_name}, {open.placement.address}</p>
                <p>Supervisor: {open.placement.supervisor_name}, {open.placement.position}{open.placement.supervisor_email ? ` • ${open.placement.supervisor_email}` : ''}{open.placement.supervisor_number ? ` • ${open.placement.supervisor_number}` : ''}</p>
              </div>
            )}
            {open.requirement_steps.map((step, i) => (
              <DocRow key={step.id} index={i + 1} name={step.name} state={step.state} date={when(step.submission_date)} remarks={step.remarks}
                reportId={step.report_id} filePath={step.file_path} busy={busy === step.report_id} rejecting={rejecting === step.report_id}
                remarksDraft={remarks} setRemarksDraft={setRemarks} onOpenFile={openFile} onDecide={decide}
                onStartReject={id => { setRejecting(id); setRemarks(''); setError(''); }} onCancelReject={() => setRejecting(null)} />
            ))}
            {open.extra_reviews.length > 0 && (
              <>
                <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider pt-2">Earlier documents waiting for a decision</h4>
                {open.extra_reviews.map(extra => (
                  <DocRow key={extra.report_id} name={extra.name} state="for_review" date={when(extra.submission_date)} remarks={extra.remarks}
                    reportId={extra.report_id} filePath={extra.file_path} busy={busy === extra.report_id} rejecting={rejecting === extra.report_id}
                    remarksDraft={remarks} setRemarksDraft={setRemarks} onOpenFile={openFile} onDecide={decide}
                    onStartReject={id => { setRejecting(id); setRemarks(''); setError(''); }} onCancelReject={() => setRejecting(null)} />
                ))}
              </>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function DocRow({ index, name, state, date, remarks, reportId, filePath, busy, rejecting, remarksDraft, setRemarksDraft, onOpenFile, onDecide, onStartReject, onCancelReject }: {
  index?: number; name: string; state: RequirementState; date: string; remarks: string | null; reportId: string | null; filePath: string | null;
  busy: boolean; rejecting: boolean; remarksDraft: string; setRemarksDraft: (v: string) => void;
  onOpenFile: (path: string) => void; onDecide: (id: string, status: 'approved' | 'rejected') => void;
  onStartReject: (id: string) => void; onCancelReject: () => void;
}) {
  const tone = state === 'approved' ? 'bg-emerald-50/50 border-emerald-200' : state === 'for_review' ? 'bg-amber-50/50 border-amber-200' : state === 'rejected' ? 'bg-rose-50/50 border-rose-200' : 'bg-slate-50 border-slate-200';
  return (
    <div className={`p-3 rounded-xl border space-y-2 ${tone}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {index && <span className="w-5 h-5 shrink-0 rounded-full flex items-center justify-center text-xs font-bold bg-white border border-slate-300">{index}</span>}
          <div className="min-w-0">
            <p className="font-bold text-slate-900 text-sm truncate">{name}</p>
            {date && <p className="text-xs text-slate-500">Submitted {date}</p>}
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded text-xs border ${PILL[state].cls}`}>{state === 'locked' ? 'Locked' : PILL[state].label}</span>
      </div>
      {remarks && state !== 'for_review' && <p className="text-xs text-slate-600 italic">Remarks: &ldquo;{remarks}&rdquo;</p>}
      {state === 'pending' && <p className="text-xs text-slate-500">Not submitted yet.</p>}
      {state === 'locked' && <p className="text-xs text-slate-400">Opens after the earlier steps are approved.</p>}
      {filePath && reportId && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => onOpenFile(filePath)} className="px-2.5 py-1 rounded text-xs font-bold bg-white text-[var(--cdm-green)] border border-slate-300 hover:bg-slate-50 cursor-pointer">View PDF</button>
          {state === 'for_review' && !rejecting && (
            <>
              <Button size="sm" loading={busy} onClick={() => onDecide(reportId, 'approved')}>Approve</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onStartReject(reportId)}>Reject…</Button>
            </>
          )}
        </div>
      )}
      {rejecting && reportId && (
        <div className="space-y-2">
          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider" htmlFor={`reject-${reportId}`}>Remarks for the student (required)</label>
          <textarea id={`reject-${reportId}`} value={remarksDraft} onChange={e => setRemarksDraft(e.target.value)} rows={2} autoFocus
            placeholder="What should the student fix?" className="w-full rounded-xl border border-slate-200 p-2.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[var(--cdm-green)]" />
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" loading={busy} onClick={() => onDecide(reportId, 'rejected')}>Confirm reject</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={onCancelReject}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}
