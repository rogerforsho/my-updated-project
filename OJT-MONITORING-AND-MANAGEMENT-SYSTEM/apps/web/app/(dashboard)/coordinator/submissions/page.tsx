'use client';

import { useEffect, useState, useCallback } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import { Badge } from '@/src/components/ui/Badge';
import Modal from '@/src/components/ui/Modal';
import { useConfirm } from '@/src/components/ui/ConfirmDialog';
import {
  getGatewayComplianceSummary,
  listReportsForCoordinator,
  listReportGroups,
  reviewReport,
  coordinatorOverrideStuckDocument,
  type ReportWithStudent,
  type GatewayComplianceSummary,
} from '@/src/services/reports';
import { CollapsibleGroup, useGroupFold } from '@/src/components/ui/CollapsibleGroup';
import { getSignedDocumentUrl } from '@/src/services/storage';
import { PagerBar, usePagedList } from '@/src/components/ui/ListControls';
import RequirementsTracker from '@/src/components/coordinator/RequirementsTracker';
import { describeReportType, GATEWAY_DOCUMENT_SPECS, isBundleType, isCoordinatorReviewType } from '@ojt/shared';
import { FileText } from '@/src/components/ui/Icons';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';

const STUCK_AFTER_MS = 7 * 24 * 60 * 60 * 1000; // mirrors the 7 days in coordinator_override_stuck_document

/** Journal still undecided by its Supervisor, or a requirement left in 'reviewed', for 7 days. */
function isStuck(r: ReportWithStudent) {
  const journal = describeReportType(r.report_type).reviewer === 'Supervisor';
  if (journal) return !r.supervisor_decision && Date.now() - new Date(r.submission_date).getTime() >= STUCK_AFTER_MS;
  return r.status === 'reviewed' && Date.now() - new Date(r.updated_at).getTime() >= STUCK_AFTER_MS;
}

function ReportGroupRows({ status, refreshKey, openingDocId, onOpen, onReview, onOverride }: {
  status: string; refreshKey: number; openingDocId: string | null;
  onOpen: (filePath: string, reportId: string) => void;
  onReview: (report: ReportWithStudent) => void;
  onOverride: (report: ReportWithStudent) => void;
}) {
  const { items: reports, page, setPage, pageSize, loading, error, totalPages, total, setPageSize } = usePagedList<ReportWithStudent>(
    (p, size) => listReportsForCoordinator(p, size, status).then((r) => ({ error: r.error, data: r.data && { items: r.data.reports, total: r.data.total } })),
    [status, refreshKey],
    null,
    'Failed to load submissions.',
  );
  const photos = useStudentPhotos(reports.map((r) => r.students?.user_id));

  if (loading && reports.length === 0) return <div className="flex items-center justify-center py-10 text-slate-400 text-sm">Loading submissions...</div>;
  if (error) return <div className="p-4"><Alert type="error" message={error} /></div>;
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200/80 bg-slate-50/80 text-xs font-semibold text-slate-600 uppercase tracking-wider">
            <tr>
              <th className="text-left px-5 py-3.5">Student Trainee</th>
              <th className="text-left px-5 py-3.5">Document Requirement</th>
              <th className="text-left px-5 py-3.5">Document File</th>
              <th className="text-left px-5 py-3.5">Supervisor Decision / Notes</th>
              <th className="text-left px-5 py-3.5">Workflow Status</th>
              <th className="text-right px-5 py-3.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {reports.map(r => (
              <tr key={r.report_id} className="hover:bg-slate-50/60 transition-colors">
                <td className="px-5 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={r.students?.users?.full_name || 'Student'} url={r.students?.user_id ? photos[r.students.user_id] : null} sizeClass="h-10 w-10" textClass="text-base" tintClass={STUDENT_AVATAR_TINT} />
                    <div>
                      <p className="font-bold text-slate-900">{r.students?.users?.full_name}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        {r.students?.student_number} • {r.students?.course}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-5 py-4">
                  <span className="font-semibold text-slate-800 capitalize">
                    {describeReportType(r.report_type).label}
                  </span>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Submitted {new Date(r.submission_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </p>
                  {r.remarks && (
                    <p className="text-xs text-slate-600 bg-slate-50 p-1.5 rounded mt-1 border border-slate-100">
                      <span className="font-bold text-slate-500">Student Note:</span> {r.remarks}
                    </p>
                  )}
                </td>
                <td className="px-5 py-4">
                  <button
                    onClick={() => onOpen(r.file_path, r.report_id)}
                    disabled={openingDocId === r.report_id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] hover:bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] text-xs font-bold transition-all cursor-pointer"
                  >
                    {openingDocId === r.report_id ? 'Opening...' : 'View Document'}
                  </button>
                </td>
                <td className="px-5 py-4 text-xs">
                  {r.supervisor_feedback || r.supervisor_decision ? (
                    <div className="bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] p-2 rounded-lg max-w-xs">
                      {r.supervisor_decision && <p className="font-bold uppercase text-[var(--cdm-green)]">{r.supervisor_decision}</p>}
                      <p className="text-[var(--cdm-green)] font-semibold">{r.supervisor_feedback}</p>
                      <span className="text-xs text-[var(--cdm-green)] block mt-1">
                        Decision recorded {r.supervisor_decided_at ? new Date(r.supervisor_decided_at).toLocaleDateString() : ''}
                      </span>
                    </div>
                  ) : (
                    <span className="text-slate-400 italic">No supervisor remarks</span>
                  )}
                </td>
                <td className="px-5 py-4">
                  <Badge className={`text-xs font-bold ${
                    (r.supervisor_decision || r.status) === 'approved' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                    (r.supervisor_decision || r.status) === 'rejected' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                    'bg-amber-50 text-amber-700 border-amber-200'
                  }`}>
                    {(r.supervisor_decision || r.status).replace(/_/g, ' ').toUpperCase()}
                  </Badge>
                </td>
                <td className="px-5 py-4 text-right">
                  {isStuck(r) ? <Button
                    variant="ghost"
                    onClick={() => onOverride(r)}
                    className="text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    Override (stuck)
                  </Button> : isCoordinatorReviewType(r.report_type) ? <Button
                    variant="ghost"
                    onClick={() => onReview(r)}
                    className="text-xs font-bold text-[var(--cdm-green)] hover:bg-[var(--cdm-green-light)] cursor-pointer"
                  >
                    Review gateway document
                  </Button> : <span className="text-xs text-slate-500">{r.report_type.toLowerCase().includes('incident') ? 'Coordinator follow-up' : describeReportType(r.report_type).reviewer === 'Supervisor' ? 'Reviewed by HTE Supervisor' : 'Progress tracking'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="p-3"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={setPageSize} /></div>
    </>
  );
}

export default function CoordinatorSubmissionsPage() {
  const { confirm, dialog: confirmDialog } = useConfirm();
  // Top-level tab: 'compliance' (Who needs requirements) vs 'feed' (Document review stream)
  const [activeTab, setActiveTab] = useState<'compliance' | 'feed'>('compliance');

  // Student requirements tracker (the cards live in RequirementsTracker)
  const [complianceData, setComplianceData] = useState<GatewayComplianceSummary | null>(null);
  const [loadingCompliance, setLoadingCompliance] = useState(true);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Document Feed State
  const [reportGroups, setReportGroups] = useState<Array<{ status: string; count: number }>>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadingReports, setLoadingReports] = useState(true);
  const fold = useGroupFold('coordinator-submissions-fold');
  const [reviewingReport, setReviewingReport] = useState<ReportWithStudent | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [missingItems, setMissingItems] = useState<string[]>([]);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [openingDocId, setOpeningDocId] = useState<string | null>(null);

  const [error, setError] = useState('');

  // Stuck-document override: decision plus a required, audited reason.
  const [overriding, setOverriding] = useState<ReportWithStudent | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  async function submitOverride(decision: 'approved' | 'rejected') {
    if (!overriding) return;
    setSubmittingAction(true);
    const result = await coordinatorOverrideStuckDocument(overriding.report_id, decision, overrideReason);
    setSubmittingAction(false);
    if (result.error) { setError(result.error.message); return; }
    setOverriding(null);
    setOverrideReason('');
    setSuccessToast(`Override recorded: ${decision}.`);
    setTimeout(() => setSuccessToast(null), 4000);
    loadReports();
    loadCompliance();
  }

  // ─── Load Gateway Compliance Data ──────────────────────────────────────────
  const loadCompliance = useCallback(async () => {
    setLoadingCompliance(true);
    const res = await getGatewayComplianceSummary();
    setLoadingCompliance(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setComplianceData(res.data);
  }, []);

  // ─── Load Document Feed Data ───────────────────────────────────────────────
  // Reloads the status headers (true counts) and tells any open group to refetch its rows.
  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    const res = await listReportGroups();
    setLoadingReports(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setReportGroups(res.data!.groups);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    loadCompliance();
  }, [loadCompliance]);

  useEffect(() => {
    if (activeTab === 'feed') {
      loadReports();
    }
  }, [activeTab, loadReports]);

  // ─── Document Preview Handler ──────────────────────────────────────────────
  async function handleOpenDocument(filePath: string, reportId: string) {
    setOpeningDocId(reportId);
    const result = await getSignedDocumentUrl(filePath, 120);
    setOpeningDocId(null);
    if (result.error || !result.data?.signedUrl) {
      alert(result.error?.message || 'Failed to generate document preview link.');
      return;
    }
    window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  // ─── Document Review Decision ──────────────────────────────────────────────
  async function submitDecision(status: 'approved' | 'rejected') {
    if (!reviewingReport) return;
    if (status === 'approved' && !await confirm({
      title: 'Approve this submission?',
      message: `${reviewingReport.students?.users?.full_name ?? 'The student'}'s ${reviewingReport.report_type} is marked approved and counts toward their clearance. The student is notified.`,
      confirmLabel: 'Approve',
    })) return;
    // Rejecting the combined file: say which of the four documents to fix.
    let remarks = reviewRemarks;
    if (status === 'rejected' && isBundleType(reviewingReport.report_type)) {
      if (missingItems.length === 0 && !reviewRemarks.trim()) {
        setError('Tick the missing or incorrect documents, or add a remark, so the student knows what to fix.');
        return;
      }
      const ticked = missingItems.length ? `Missing or incorrect: ${missingItems.join(', ')}.` : '';
      remarks = [ticked, reviewRemarks.trim()].filter(Boolean).join(' ');
    }
    setSubmittingAction(true);
    const result = await reviewReport(reviewingReport.report_id, status, remarks);
    setSubmittingAction(false);
    if (result.error) {
      setError(result.error.message);
      return;
    }
    setReviewingReport(null);
    setReviewRemarks('');
    setMissingItems([]);
    setSuccessToast(`Submission successfully marked as ${status}.`);
    setTimeout(() => setSuccessToast(null), 4000);
    // Refresh both views
    loadReports();
    loadCompliance();
  }

  // ─── Document Feed ─────────────────────────────────────────────────────────
  const totalReports = reportGroups.reduce((n, g) => n + g.count, 0);
  const reportStatuses = reportGroups.map((g) => g.status);
  // shortcut: the tracker pages client-side over the full compliance summary, move server-side past a few thousand trainees


  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto page-fade-in">
      {confirmDialog}
      {/* Page Title & Main Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-black text-slate-900 tracking-tight">Document Review</h1>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] text-[var(--cdm-green)]">
              CdM Practicum
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">
            Track student pre-deployment compliance, identify missing documents, and approve submissions.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center bg-slate-100/90 p-1.5 rounded-xl border border-slate-200 self-start md:self-auto">
          <button
            onClick={() => setActiveTab('compliance')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'compliance'
                ? 'bg-[var(--cdm-green)] text-[var(--cdm-sand)] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Student Requirements</span>
            {complianceData && complianceData.needs_review > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-xs font-black ${
                activeTab === 'compliance' ? 'bg-[var(--cdm-sand)] text-[var(--cdm-green)]' : 'bg-rose-500 text-white'
              }`}>
                {complianceData.needs_review}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab('feed')}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'feed'
                ? 'bg-[var(--cdm-green)] text-[var(--cdm-sand)] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>Document Review Feed</span>
            {totalReports > 0 && (
              <span className={`px-1.5 py-0.5 rounded-full text-xs font-black ${
                activeTab === 'feed' ? 'bg-[var(--cdm-sand)] text-[var(--cdm-green)]' : 'bg-slate-300 text-slate-700'
              }`}>
                {totalReports}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Notifications / Alerts */}
      {error && <Alert type="error" message={error} />}
      {successToast && <Alert type="success" message={successToast} />}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: PRE-DEPLOYMENT GATEWAY COMPLIANCE ("WHO NEEDS REQUIREMENTS")     */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'compliance' && (
        <RequirementsTracker data={complianceData} loading={loadingCompliance} onChanged={loadCompliance}
          onNotice={message => { setSuccessToast(message); setTimeout(() => setSuccessToast(null), 4000); }} />
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: DOCUMENT REVIEW FEED (INDIVIDUAL UPLOAD STREAM)                   */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'feed' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
              Submitted Documents ({totalReports})
            </p>
            {reportGroups.length > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => fold.setAll(reportStatuses, true)}>Expand all</Button>
                <Button variant="outline" onClick={() => fold.setAll(reportStatuses, false)}>Collapse all</Button>
              </div>
            )}
          </div>

          {loadingReports && reportGroups.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex items-center justify-center py-20 text-slate-400 text-sm">
              Loading submissions...
            </div>
          ) : reportGroups.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm flex flex-col items-center justify-center py-20 text-slate-400">
              <FileText className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-700">No submissions found</p>
              <p className="text-xs text-slate-400 mt-1">No documents have been submitted yet.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {reportGroups.map((g) => (
                <CollapsibleGroup
                  key={g.status}
                  title={g.status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}
                  summary={`${g.count} ${g.count === 1 ? 'document' : 'documents'}`}
                  badge={g.status === 'submitted' ? <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-amber-50 text-amber-700 border border-amber-200">{g.count} to review</span> : undefined}
                  // Only documents waiting for review start open; the rest stay folded until opened.
                  open={fold.isOpen(g.status, g.status === 'submitted')}
                  onToggle={() => fold.toggle(g.status, g.status === 'submitted')}
                >
                  <ReportGroupRows
                    status={g.status}
                    refreshKey={refreshKey}
                    openingDocId={openingDocId}
                    onOpen={handleOpenDocument}
                    onOverride={(r) => { setOverriding(r); setOverrideReason(''); }}
                    onReview={(r) => { setReviewingReport(r); setReviewRemarks(r.remarks || ''); setMissingItems([]); }}
                  />
                </CollapsibleGroup>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════════════ */}
      {/* MODAL 2: COORDINATOR SIGN-OFF MODAL                                     */}
      {/* ═══════════════════════════════════════════════════════════════════════ */}
      <Modal
        title={`Override stuck document: ${overriding?.students?.users?.full_name || ''}`}
        open={!!overriding}
        onClose={() => setOverriding(null)}
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <Button variant="ghost" onClick={() => setOverriding(null)} disabled={submittingAction}>Cancel</Button>
            <div className="flex gap-2">
              <Button onClick={() => submitOverride('rejected')} loading={submittingAction} disabled={overrideReason.trim().length < 10}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold">Return / Reject</Button>
              <Button onClick={() => submitOverride('approved')} loading={submittingAction} disabled={overrideReason.trim().length < 10}
                className="bg-[var(--cdm-green)] hover:bg-[var(--cdm-green-light)] text-[var(--cdm-sand)] font-bold">Approve</Button>
            </div>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            {overriding ? describeReportType(overriding.report_type).label : ''} has waited 7 days or more. Your decision replaces the Supervisor&apos;s and is written to the audit log with your reason.
          </p>
          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider" htmlFor="override-reason">Reason (10 to 1000 characters)</label>
          <textarea id="override-reason" value={overrideReason} onChange={e => setOverrideReason(e.target.value)} rows={3} maxLength={1000}
            className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[var(--cdm-green)]" />
        </div>
      </Modal>

      <Modal
        title={`Sign-off: ${reviewingReport?.students?.users?.full_name || 'Submission'}`}
        open={!!reviewingReport}
        onClose={() => setReviewingReport(null)}
        footer={
          <div className="flex items-center justify-between w-full gap-2">
            <Button
              variant="ghost"
              onClick={() => setReviewingReport(null)}
              disabled={submittingAction}
            >
              Cancel
            </Button>
            <div className="flex gap-2">
              <Button
                onClick={() => submitDecision('rejected')}
                loading={submittingAction}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold"
              >
                Reject Submission
              </Button>
              <Button
                onClick={() => submitDecision('approved')}
                loading={submittingAction}
                className="bg-[var(--cdm-green)] hover:bg-[var(--cdm-green-light)] text-[var(--cdm-sand)] font-bold"
              >
                Approve & Sign Off
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
            <p className="font-bold text-slate-800">
              Requirement: <span>{reviewingReport ? describeReportType(reviewingReport.report_type).label : ''}</span>
            </p>
            <p className="text-slate-500">
              Student Number: <span className="font-mono">{reviewingReport?.students?.student_number}</span> ({reviewingReport?.students?.course})
            </p>
            {reviewingReport?.supervisor_feedback && (
              <p className="text-[var(--cdm-green)] font-semibold pt-1 border-t border-slate-200">
                Mentor Endorsement: {reviewingReport.supervisor_feedback}
              </p>
            )}
          </div>

          {reviewingReport && isBundleType(reviewingReport.report_type) && (
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                If rejecting: tick what is missing or incorrect
              </legend>
              {GATEWAY_DOCUMENT_SPECS.map(spec => (
                <label key={spec.id} className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={missingItems.includes(spec.name)}
                    onChange={e => setMissingItems(prev => e.target.checked ? [...prev, spec.name] : prev.filter(n => n !== spec.name))}
                  />
                  {spec.name}
                </label>
              ))}
            </fieldset>
          )}

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
              OJT Coordinator Assessment Remarks
            </label>
            <textarea
              value={reviewRemarks}
              onChange={e => setReviewRemarks(e.target.value)}
              placeholder="Add feedback, reasons for revision, or clearance acknowledgement..."
              rows={3}
              className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[var(--cdm-green)]"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
