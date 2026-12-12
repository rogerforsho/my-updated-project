'use client';

import { Skeleton } from '@/src/components/ui/Skeleton';
import { useCallback, useEffect, useRef, useState } from 'react';
import Alert from '@/src/components/ui/Alert';
import Button from '@/src/components/ui/Button';
import { Badge } from '@/src/components/ui/Badge';
import { AdvisorSelect } from '@/src/components/coordinator/AdvisorSelect';
import Modal from '@/src/components/ui/Modal';
import { useConfirm } from '@/src/components/ui/ConfirmDialog';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { outOfRangePage } from '@/src/lib/paging';
import { batchApprovalMessages, summarizeBatchApproval } from '@/src/lib/batch-approval';
import { listPendingStudents, updateStudentAccountStatus } from '@/src/services/auth';
import { listAdvisorOptions, type AdvisorOption } from '@/src/services/advisors';
import { STUDENT_REGISTRATION_COURSES } from '@ojt/shared';
import { FileText, GraduationCap } from '@/src/components/ui/Icons';

const MIN_REJECTION_REASON = 10;

function yearLabel(year: number) {
  if (!year) return '—';
  const suffix = year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th';
  return `${year}${suffix} Year`;
}

type PendingStudent = {
  user_id: string;
  full_name: string;
  email: string;
  student_number: string;
  course: string;
  year_level: number;
  created_at: string;
  id_card_path?: string | null;
  id_card_front_signed_url?: string | null;
  id_card_back_signed_url?: string | null;
};


export default function CoordinatorApprovalsPage() {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [students, setStudents] = useState<PendingStudent[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  const [loading, setLoading] = useState(true);
  // loadError replaces the list with a Retry button; actionError is a banner only, so the list stays visible.
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  const [actionLoading, setActionLoading] = useState('');
  const [batchLoading, setBatchLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [advisors, setAdvisors] = useState<AdvisorOption[]>([]);
  const [approveAdvisorId, setApproveAdvisorId] = useState('');
  useEffect(() => { listAdvisorOptions().then(r => { if (r.data) setAdvisors(r.data); }); }, []);
  const [courseFilter, setCourseFilter] = useState('All');
  const [programs, setPrograms] = useState<string[]>([]);
  const requestRef = useRef(0);
  const [viewingId, setViewingId] = useState<{ frontUrl: string; backUrl?: string; name: string; number: string; course: string; yearLevel: number } | null>(null);

  // Rejection modal state
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<PendingStudent | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const load = useCallback(async (pageNumber: number) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setLoadError('');
    setSelectedIds([]);
    try {
      const result = await listPendingStudents(pageNumber, pageSize, courseFilter);
      if (requestId !== requestRef.current) return;
      if (result.error) { setLoadError(result.error.message); return; }
      // Acting on the last row of the last page leaves it empty: step back and let the page effect reload.
      const back = outOfRangePage(pageNumber, pageSize, result.data?.total ?? 0);
      if (back) { setPage(back); return; }
      setStudents(result.data?.students ?? []);
      setTotal(result.data?.total ?? 0);
      setPrograms(result.data?.programs ?? []);
    } catch {
      if (requestId === requestRef.current) setLoadError('Unable to load registrations. Please retry.');
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [courseFilter, pageSize]);

  useEffect(() => { load(page); }, [page, load]);

  async function handleAction(user_id: string, status: 'active' | 'rejected') {
    setActionError('');
    setSuccess('');

    if (status === 'rejected') {
      const target = students.find(s => s.user_id === user_id);
      if (target) {
        setRejectTarget(target);
        setRejectionReason('');
        setRejectModalOpen(true);
      }
      return;
    }

    const name = students.find(s => s.user_id === user_id)?.full_name ?? 'this student';
    if (!await confirm({ title: `Approve ${name}?`, message: 'The registration is approved and an approval email is sent.', confirmLabel: 'Approve' })) return;
    setActionLoading(user_id);
    const result = await updateStudentAccountStatus(user_id, status, undefined, approveAdvisorId || undefined);
    setActionLoading('');

    if (result.error) {
      setActionError(result.error.message);
      return;
    }

    if (result.data?.advisorError) setActionError(result.data.advisorError);
    setSuccess('Student registration approved; the notification was saved and the email was queued for delivery.');
    load(page);
  }

  async function confirmReject() {
    if (!rejectTarget || rejectionReason.trim().length < MIN_REJECTION_REASON) return;
    setRejectSubmitting(true);
    setActionError('');
    setSuccess('');

    const result = await updateStudentAccountStatus(
      rejectTarget.user_id,
      'rejected',
      rejectionReason.trim()
    );
    setRejectSubmitting(false);

    if (result.error) {
      setActionError(result.error.message);
      return;
    }

    setRejectModalOpen(false);
    setSuccess(`Registration for ${rejectTarget.full_name} rejected; the notification was saved and the email was queued for delivery.`);
    load(page);
  }

  async function handleBatchApprove() {
    const visibleIds = students.map(s => s.user_id);
    // Only explicitly selected rows, so nobody bulk-approves IDs they never looked at.
    const targetIds = selectedIds.filter(id => visibleIds.includes(id));
    if (targetIds.length === 0) return;

    if (!await confirm({ title: `Approve ${targetIds.length} pending student(s)?`, message: 'Each registration is approved and an approval email is sent.', confirmLabel: 'Approve all' })) return;

    setBatchLoading(true);
    setActionError('');
    setSuccess('');

    try {
      const chunkSize = 5;
      const results: PromiseSettledResult<Awaited<ReturnType<typeof updateStudentAccountStatus>>>[] = [];
      for (let i = 0; i < targetIds.length; i += chunkSize) {
        const chunk = targetIds.slice(i, i + chunkSize);
        results.push(...await Promise.allSettled(chunk.map(id => updateStudentAccountStatus(id, 'active', undefined, approveAdvisorId || undefined))));
      }
      setSelectedIds([]);
      await load(page);
      const messages = batchApprovalMessages(summarizeBatchApproval(results), targetIds.length);
      setSuccess(messages.success);
      setActionError(messages.error);
    } finally { setBatchLoading(false); }
  }

  const toggleSelectAll = () => {
    if (selectedIds.length === filteredStudents.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredStudents.map(s => s.user_id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const courses = ['All', ...STUDENT_REGISTRATION_COURSES.filter(c => programs.includes(c))];
  const filteredStudents = students;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto page-fade-in">
      {confirmDialog}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Student Registration Approvals</h1>
          <p className="text-sm text-slate-500 mt-1">Review, verify, and activate pending 4th-year ICS & IBE practicum trainee accounts.</p>
        </div>
        {students.length > 0 && (
          <div className="flex items-center gap-3">
            {advisors.length > 0 && (
              <div className="w-56">
                <AdvisorSelect aria-label="Assign an advisor when approving" placeholder="No advisor yet" clearable
                  advisors={advisors} value={approveAdvisorId} onChange={setApproveAdvisorId} />
              </div>
            )}
            <Button
              onClick={handleBatchApprove}
              loading={batchLoading}
              disabled={loading || !!actionLoading || rejectSubmitting || !!loadError || selectedIds.length === 0}
              title={selectedIds.length === 0 ? 'Tick the registrations you have verified first' : undefined}
              className="bg-[var(--cdm-green)] hover:bg-[var(--cdm-green-light)] text-white shadow-sm font-medium text-xs sm:text-sm px-4 py-2"
            >
              Approve Selected ({selectedIds.length})
            </Button>
          </div>
        )}
      </div>

      {(loadError || actionError) && <Alert type="error" message={loadError || actionError} />}
      {success && <Alert type="success" message={success} />}

      {/* Course Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {courses.map((c) => (
          <button
            key={c}
            disabled={batchLoading}
            onClick={() => { requestRef.current++; setSelectedIds([]); setPage(1); setCourseFilter(c); }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
              courseFilter === c
                ? 'bg-[var(--cdm-green)] text-white shadow-sm'
                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-100" aria-busy="true" aria-label="Loading pending students">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-4 p-4">
                <Skeleton className="w-10 h-10 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-1/3 rounded" />
                  <Skeleton className="h-3 w-1/2 rounded" />
                </div>
                <Skeleton className="h-8 w-24 rounded-xl" />
              </div>
            ))}
          </div>
        ) : loadError ? (
          <div className="p-8 text-center"><Button variant="outline" onClick={() => load(page)}>Retry loading registrations</Button></div>
        ) : filteredStudents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <GraduationCap className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-600">No pending registrations match this view.</p>
            <p className="text-xs text-slate-400 mt-1">{courses.length > 2 ? 'Try another degree program or page.' : 'New registrations for your program will appear here.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-cards w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3.5 w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === filteredStudents.length && filteredStudents.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-[var(--cdm-green)] focus:ring-[var(--cdm-green)]"
                    />
                  </th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Student</th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Email</th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Degree Program</th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Year Level</th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Student ID</th>
                  <th className="px-5 py-3.5 font-medium text-slate-600">Requested Date</th>
                  <th className="px-5 py-3.5 text-right font-medium text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStudents.map(student => {
                  const isSelected = selectedIds.includes(student.user_id);
                  return (
                    <tr key={student.user_id} className={`hover:bg-slate-50/60 transition-colors ${isSelected ? 'bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)]' : ''}`}>
                      <td className="px-4 py-4">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(student.user_id)}
                          className="rounded border-slate-300 text-[var(--cdm-green)] focus:ring-[var(--cdm-green)]"
                        />
                      </td>
                      <td data-label="Student" className="px-5 py-4">
                        <p className="font-semibold text-slate-900">{student.full_name}</p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">{student.student_number}</p>
                      </td>
                      <td data-label="Email" className="px-5 py-4 text-slate-600 font-mono text-xs">{student.email}</td>
                      <td data-label="Program" className="px-5 py-4">
                        <Badge variant="outline" className="text-xs font-semibold bg-slate-50">
                          {student.course}
                        </Badge>
                      </td>
                      <td data-label="Year" className="px-5 py-4 text-slate-700 font-medium">{yearLabel(student.year_level)}</td>
                      <td data-label="Student ID" className="px-5 py-4">
                        {student.id_card_front_signed_url ? (
                          <button
                            type="button"
                            onClick={() => setViewingId({
                              frontUrl: student.id_card_front_signed_url!,
                              backUrl: student.id_card_back_signed_url ?? undefined,
                              name: student.full_name,
                              number: student.student_number,
                              course: student.course,
                              yearLevel: student.year_level,
                            })}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] hover:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] transition-colors cursor-pointer"
                          >
                            <FileText className="w-4 h-4 shrink-0" aria-hidden="true" /> Inspect ID
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Not attached</span>
                        )}
                      </td>
                      <td data-label="Requested" className="px-5 py-4 text-slate-500 text-xs">{new Date(student.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex gap-2 justify-end">
                          <Button
                            variant="ghost"
                            onClick={() => handleAction(student.user_id, 'rejected')}
                            loading={actionLoading === student.user_id}
                            className="text-red-600 hover:bg-red-50 text-xs px-3 py-1.5"
                          >
                            Reject
                          </Button>
                          <Button
                            onClick={() => handleAction(student.user_id, 'active')}
                            loading={actionLoading === student.user_id}
                            className="bg-[var(--cdm-green)] hover:bg-[var(--cdm-green-light)] text-white text-xs px-3 py-1.5"
                          >
                            Approve
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viewingId && (
        <Modal
          title={`Validated Student ID — ${viewingId.name}`}
          open={!!viewingId}
          onClose={() => setViewingId(null)}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600 pb-2 border-b border-slate-100">
              <span className="font-mono font-semibold">Student No: {viewingId.number}</span>
              <span className="font-semibold px-2 py-0.5 rounded bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">{viewingId.course} • {yearLabel(viewingId.yearLevel)}</span>
            </div>

            <div className="w-full max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="grid gap-4 sm:grid-cols-2">
                {([
                  { label: 'Front', url: viewingId.frontUrl },
                  ...(viewingId.backUrl ? [{ label: 'Back', url: viewingId.backUrl }] : []),
                ]).map(({ label, url }) => (
                  <div key={label} className="min-w-0">
                    <p className="mb-2 text-sm font-semibold text-slate-700">{label}</p>
                    {url.toLowerCase().includes('.pdf') ? (
                      <iframe src={url} className="w-full h-[450px] rounded-lg" title={`Student ID ${label}`} />
                    ) : (
                      <img src={url} alt={`${viewingId.name} ID Card ${label}`} className="max-h-[450px] w-auto object-contain rounded-lg shadow-xs" />
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-between items-center pt-2 text-xs text-slate-500">
              <div className="flex gap-3">
                <a href={viewingId.frontUrl} target="_blank" rel="noreferrer" className="text-[var(--cdm-green)] font-semibold hover:underline">Open front</a>
                {viewingId.backUrl && <a href={viewingId.backUrl} target="_blank" rel="noreferrer" className="text-[var(--cdm-green)] font-semibold hover:underline">Open back</a>}
              </div>
              <Button variant="ghost" onClick={() => setViewingId(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Reject Registration Modal */}
      {rejectModalOpen && rejectTarget && (
        <Modal
          title="Reject Student Registration"
          open={rejectModalOpen}
          onClose={() => setRejectModalOpen(false)}
        >
          <div className="space-y-4">
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-1">
              <p className="font-bold text-rose-900 text-sm">{rejectTarget.full_name}</p>
              <p className="text-rose-700">
                {rejectTarget.student_number} • {rejectTarget.course} • {yearLabel(rejectTarget.year_level)}
              </p>
              <p className="text-rose-600 text-xs pt-1">
                Rejecting this registration will notify the student at <strong className="font-semibold">{rejectTarget.email}</strong>.
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="rejection-reason" className="text-xs font-bold text-slate-700">
                Reason for Rejection / Correction Instructions
              </label>
              <textarea
                id="rejection-reason"
                minLength={MIN_REJECTION_REASON}
                maxLength={1000}
                value={rejectionReason}
                onChange={e => setRejectionReason(e.target.value)}
                placeholder="e.g., Unclear student ID photo, student number mismatch, or unverified enrollment. Please re-register with a clear copy of your CdM ID."
                rows={3}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-900 outline-none focus:ring-2 focus:ring-[var(--cdm-green)]"
                required
              />
              <p className="text-xs text-slate-500">At least {MIN_REJECTION_REASON} characters. The student receives this so they know what to fix.</p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="ghost"
                type="button"
                onClick={() => setRejectModalOpen(false)}
                disabled={rejectSubmitting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                loading={rejectSubmitting}
                disabled={rejectionReason.trim().length < MIN_REJECTION_REASON}
                onClick={confirmReject}
                className="bg-rose-600 hover:bg-rose-700 text-white"
              >
                Confirm Rejection
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <div className="mt-4"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { changePageSize(n); setPage(1); }} /></div>
    </div>
  );
}
