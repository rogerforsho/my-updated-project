'use client';

import { useEffect, useState, useCallback } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';
import Badge from '@/src/components/ui/Badge';
import Modal from '@/src/components/ui/Modal';
import { useConfirm } from '@/src/components/ui/ConfirmDialog';
import Input from '@/src/components/ui/Input';
import {
  listAssignments, listAssignmentGroups, createAssignment, updateAssignmentStatus, reopenAssignment, updateStudentStatus,
  listStudentsForAssignment, listSupervisorsForCompany,
  type AssignmentDetail, type StudentAssignmentOption,
} from '@/src/services/assignments';
import { CollapsibleGroup, useGroupFold } from '@/src/components/ui/CollapsibleGroup';
import { CompanyPicker } from '@/src/components/ui/CompanyPicker';
import { SearchableSelect } from '@/src/components/ui/SearchableSelect';
import { TraineePicker } from '@/src/components/coordinator/TraineePicker';
import PlacementBasisCard from '@/src/components/coordinator/PlacementBasisCard';
import { listCompanyBranches, getCompanyCapacity } from '@/src/services/companies';
import {
  listPracticumSchedules, reviewPracticumSchedule,
  type ScheduleDetail,
} from '@/src/services/schedule';
import { PagerBar, SearchBox, usePagedList } from '@/src/components/ui/ListControls';
import { GATEWAY_DOCUMENT_SPECS, type AssignmentStatus, type DbCompanyBranch, type StudentStatus } from '@ojt/shared';
import { AlertTriangle, Calendar, ClipboardCheck } from '@/src/components/ui/Icons';


const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function AssignmentGroupRows({ companyId, search, refreshKey, onComplete, onTerminate, onReopen, onStudentStatus }: {
  companyId: string; search: string; refreshKey: number;
  onComplete: (id: string) => void; onTerminate: (id: string) => void; onReopen: (id: string) => void;
  onStudentStatus: (studentId: string, status: StudentStatus) => void;
}) {
  const { items: assignments, page, setPage, pageSize, loading, error, totalPages, total, setPageSize } = usePagedList<AssignmentDetail>(
    (p, size) => listAssignments(p, size, search, companyId).then((r) => ({ error: r.error, data: r.data && { items: r.data.assignments, total: r.data.total } })),
    [search, companyId, refreshKey],
    search,
    'Failed to load assignments.',
  );
  const photos = useStudentPhotos(assignments.map((a) => a.students?.user_id));

  if (loading && assignments.length === 0) return <div className="flex items-center justify-center py-10 text-slate-400 text-sm">Loading...</div>;
  if (error) return <div className="p-4"><Alert type="error" message={error} /></div>;
  return (
    <>
      <div className="overflow-x-auto" role="region" aria-label="Active trainee assignments" tabIndex={0}>
      <table className="table-cards w-full min-w-[800px] text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50/50">
            <th className="text-left px-5 py-3.5 font-medium text-slate-500">Student</th>
            <th className="text-left px-5 py-3.5 font-medium text-slate-500">Host Establishment</th>
            <th className="text-left px-5 py-3.5 font-medium text-slate-500">Designated Supervisor</th>
            <th className="text-left px-5 py-3.5 font-medium text-slate-500">Placement Date</th>
            <th className="text-left px-5 py-3.5 font-medium text-slate-500">Status</th>
            <th className="px-5 py-3.5" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {assignments.map(a => (
            <tr key={a.assignment_id} className="hover:bg-slate-50/50 transition-colors">
              <td className="px-5 py-4">
                <div className="flex items-center gap-3">
                <Avatar name={a.students?.users?.full_name || 'Student'} url={a.students?.user_id ? photos[a.students.user_id] : null} sizeClass="h-10 w-10" textClass="text-base" tintClass={STUDENT_AVATAR_TINT} />
                <div className="min-w-0">
                <p className="font-medium text-slate-900">{a.students?.users?.full_name}</p>
                <p className="text-xs text-slate-500 tabular-nums">{a.students?.student_number} • {a.students?.course}</p>
                <div className="mt-1 flex items-center gap-2">
                  <Badge status={a.students?.status}>{a.students?.status?.toUpperCase()}</Badge>
                  <select
                    aria-label={`Set student status for ${a.students?.users?.full_name ?? 'student'}`}
                    value=""
                    onChange={e => e.target.value && onStudentStatus(a.student_id, e.target.value as StudentStatus)}
                    className="text-xs border border-slate-200 rounded px-1 py-0.5"
                  >
                    <option value="">Set status…</option>
                    <option value="dropped">DROPPED</option>
                    <option value="inc">INC</option>
                    <option value="terminated">TERMINATED</option>
                  </select>
                </div>
                </div>
                </div>
              </td>
              <td data-label="Host" className="px-5 py-4 text-slate-700 font-medium">{a.companies?.company_name}<span className="block text-xs font-normal text-slate-500">{a.company_branches?.branch_name || 'Branch unavailable'}</span></td>
              <td data-label="Supervisor" className="px-5 py-4">
                <p className="text-slate-700">{a.supervisors?.users?.full_name}</p>
                <p className="text-xs text-slate-400">{a.supervisors?.position}</p>
              </td>
              <td data-label="Placed" className="px-5 py-4 text-slate-500">{a.start_date}</td>
              <td data-label="Status" className="px-5 py-4"><Badge status={a.assignment_status} /></td>
              <td className="px-5 py-4">
                {a.assignment_status === 'active' && (
                  <div className="flex gap-2 justify-end">
                    <Button variant="ghost" onClick={() => onComplete(a.assignment_id)}>Complete</Button>
                    <Button variant="ghost" onClick={() => onTerminate(a.assignment_id)} className="text-rose-600 hover:bg-rose-50">Terminate</Button>
                  </div>
                )}
                {a.assignment_status === 'completed' && (
                  <div className="flex justify-end">
                    <Button variant="ghost" onClick={() => onReopen(a.assignment_id)}>Reopen</Button>
                  </div>
                )}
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

export default function AssignmentsPage() {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [activeTab, setActiveTab] = useState<'assignments' | 'proposals'>('assignments');
  const [groups, setGroups] = useState<Array<{ company_id: string; company_name: string; count: number; active: number }>>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const fold = useGroupFold('coordinator-assignments-fold', search);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Proposals State
  const [proposals, setProposals] = useState<ScheduleDetail[]>([]);
  const [proposalsTotal, setProposalsTotal] = useState(0);
  const [proposalsLoading, setProposalsLoading] = useState(false);
  const [proposalsFilter, setProposalsFilter] = useState<'pending' | 'all'>('pending');
  const proposalPhotos = useStudentPhotos(proposals.map((p) => p.students?.user_id));

  // Manual Assignment Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const [students, setStudents] = useState<StudentAssignmentOption[]>([]);
  const [supervisors, setSupervisors] = useState<{ supervisor_id: string; full_name: string; position: string }[]>([]);
  const [branches, setBranches] = useState<DbCompanyBranch[]>([]);
  const [capacity, setCapacity] = useState<{ active: number; limit: number; atCapacity: boolean } | null>(null);

  const [form, setForm] = useState({
    student_id: '', company_id: '', branch_id: '', supervisor_id: '', start_date: '', end_date: '',
  });
  const [formReason, setFormReason] = useState('');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewCompanyLabel, setReviewCompanyLabel] = useState<string | null>(null);
  const [formCompanyLabel, setFormCompanyLabel] = useState('');

  // Review Proposal Modal State
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [selectedProposal, setSelectedProposal] = useState<ScheduleDetail | null>(null);
  const [reviewForm, setReviewForm] = useState({
    company_id: '',
    branch_id: '',
    supervisor_id: '',
    start_date: '',
    end_date: '',
    feedback: '',
  });
  const [reviewSupervisors, setReviewSupervisors] = useState<{ supervisor_id: string; full_name: string; position: string }[]>([]);
  const [reviewBranches, setReviewBranches] = useState<DbCompanyBranch[]>([]);
  const [reviewCapacity, setReviewCapacity] = useState<{ active: number; limit: number; atCapacity: boolean } | null>(null);
  const [reviewError, setReviewError] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Reloads the company headers (true counts) and tells any open group to refetch its rows.
  const loadAssignments = useCallback(async () => {
    setLoading(true);
    setError('');
    const result = await listAssignmentGroups(search);
    setLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setGroups(result.data!.groups);
    setRefreshKey((k) => k + 1);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchText.trim()); }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  const loadProposals = useCallback(async (filter: 'pending' | 'all') => {
    setProposalsLoading(true);
    const result = await listPracticumSchedules(filter, 1, 50);
    setProposalsLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setProposals(result.data?.schedules || []);
    setProposalsTotal(result.data?.total || 0);
  }, []);

  useEffect(() => {
    (async () => { await loadAssignments(); await loadProposals(proposalsFilter); })();
  }, [loadAssignments, loadProposals, proposalsFilter]);

  async function openCreate() {
    setForm({ student_id: '', company_id: '', branch_id: '', supervisor_id: '', start_date: '', end_date: '' });
    setFormReason('');
    setFormCompanyLabel('');
    setFormError('');
    setSupervisors([]);
    setCapacity(null);
    setBranches([]);

    const studentsRes = await listStudentsForAssignment();
    if (studentsRes.data) setStudents(studentsRes.data);
    setModalOpen(true);
  }

  async function handleCompanyChange(company_id: string) {
    setForm(f => ({ ...f, company_id, branch_id: '', supervisor_id: '' }));
    setCapacity(null);
    if (!company_id) { setSupervisors([]); setBranches([]); return; }

    const [supRes, capRes, branchRes] = await Promise.all([
      listSupervisorsForCompany(company_id),
      getCompanyCapacity(company_id),
      listCompanyBranches(company_id),
    ]);

    if (supRes.data) setSupervisors(supRes.data);
    if (branchRes.data) {
      setBranches(branchRes.data);
      setForm(f => ({ ...f, branch_id: branchRes.data?.[0]?.branch_id ?? '' }));
    }
    if (capRes.data) {
      setCapacity({
        active: capRes.data.active_interns,
        limit: capRes.data.recommended_capacity,
        atCapacity: capRes.data.is_at_capacity,
      });
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const trainee = students.find(s => s.student_id === form.student_id)?.full_name ?? 'this trainee';
    if (!await confirm({
      title: 'Confirm deployment?',
      message: `${trainee} will be placed at ${formCompanyLabel || 'the selected company'} starting ${form.start_date}. The student is notified.`,
      confirmLabel: 'Deploy trainee',
    })) return;
    setSaving(true);
    const result = await createAssignment({
      student_id: form.student_id,
      company_id: form.company_id,
      branch_id: form.branch_id,
      supervisor_id: form.supervisor_id,
      start_date: form.start_date,
      end_date: form.end_date || undefined,
      deviation_reason: formReason,
    });
    setSaving(false);
    if (result.error) { setFormError(result.error.message); return; }
    setModalOpen(false);
    loadAssignments();
  }

  async function handleStatusChange(assignment_id: string, status: AssignmentStatus) {
    const verb = status === 'completed' ? 'Complete' : 'Terminate';
    if (!await confirm({
      title: `${verb} this placement?`,
      message: "The student's attendance closes right away and this cannot be undone from this page.",
      confirmLabel: verb,
      destructive: status === 'terminated',
    })) return;
    let result = await updateAssignmentStatus(assignment_id, status);
    // Blocked completion: offer an override with a reason, which the server records in the audit log.
    if (status === 'completed' && result.error?.message.startsWith('Completion requirements not met')) {
      const reason = window.prompt(`${result.error.message}\n\nOverride reason:`);
      if (!reason) { setError(result.error.message); return; }
      result = await updateAssignmentStatus(assignment_id, status, reason);
    }
    if (result.error) { setError(result.error.message); return; }
    loadAssignments();
  }

  async function handleReopen(assignment_id: string) {
    if (!await confirm({
      title: 'Reopen this placement?',
      message: 'The student goes back to an active placement and can log attendance again. You will be asked for a reason, which is saved in the audit log.',
      confirmLabel: 'Reopen',
    })) return;
    const reason = window.prompt('Reason for reopening (at least 10 characters):');
    if (!reason) return;
    const result = await reopenAssignment(assignment_id, reason);
    if (result.error) { setError(result.error.message); return; }
    loadAssignments();
  }

  async function handleStudentStatusChange(student_id: string, status: StudentStatus) {
    if (!await confirm({ title: `Set student status to ${status.toUpperCase()}?`, message: 'This changes the student record and is written to the audit log.', confirmLabel: 'Set status', destructive: true })) return;
    const result = await updateStudentStatus(student_id, status);
    if (result.error) { setError(result.error.message); return; }
    loadAssignments();
  }

  // Handle reviewing a student proposal
  async function openReviewProposal(prop: ScheduleDetail) {
    setSelectedProposal(prop);
    setReviewReason('');
    setReviewCompanyLabel(null);
    setReviewError('');
    setReviewSubmitting(false);

    const initialCompanyId = prop.company_id || '';
    const branchRes = initialCompanyId ? await listCompanyBranches(initialCompanyId) : null;
    const initialBranchId = prop.branch_id || branchRes?.data?.[0]?.branch_id || '';
    setReviewBranches(branchRes?.data || []);
    setReviewForm({
      company_id: initialCompanyId,
      branch_id: initialBranchId,
      supervisor_id: '',
      start_date: prop.start_date || '',
      end_date: prop.end_date || '',
      feedback: prop.coordinator_feedback || '',
    });

    if (initialCompanyId) {
      const [supRes, capRes] = await Promise.all([
        listSupervisorsForCompany(initialCompanyId),
        getCompanyCapacity(initialCompanyId),
      ]);
      if (supRes.data) setReviewSupervisors(supRes.data);
      if (capRes.data) {
        setReviewCapacity({
          active: capRes.data.active_interns,
          limit: capRes.data.recommended_capacity,
          atCapacity: capRes.data.is_at_capacity,
        });
      }
    } else {
      setReviewSupervisors([]);
      setReviewCapacity(null);
    }

    setReviewModalOpen(true);
  }

  async function handleReviewCompanyChange(company_id: string) {
    setReviewForm(f => ({ ...f, company_id, branch_id: '', supervisor_id: '' }));
    setReviewCapacity(null);
    if (!company_id) { setReviewSupervisors([]); setReviewBranches([]); return; }

    const [supRes, capRes, branchRes] = await Promise.all([
      listSupervisorsForCompany(company_id),
      getCompanyCapacity(company_id),
      listCompanyBranches(company_id),
    ]);

    if (supRes.data) setReviewSupervisors(supRes.data);
    if (branchRes.data) {
      setReviewBranches(branchRes.data);
      setReviewForm(f => ({ ...f, branch_id: branchRes.data?.[0]?.branch_id ?? '' }));
    }
    if (capRes.data) {
      setReviewCapacity({
        active: capRes.data.active_interns,
        limit: capRes.data.recommended_capacity,
        atCapacity: capRes.data.is_at_capacity,
      });
    }
  }

  async function handleProposalDecision(action: 'approve' | 'reject' | 'modify') {
    if (!selectedProposal) return;
    setReviewError('');

    if (action === 'approve') {
      if (!reviewForm.company_id) {
        setReviewError('Please select a Host Training Establishment to deploy this trainee.');
        return;
      }
      if (!reviewForm.supervisor_id) {
        setReviewError('Please assign a Designated Industry Supervisor.');
        return;
      }
      if (!reviewForm.start_date) {
        setReviewError('Please specify the Placement Start Date.');
        return;
      }
      const trainee = selectedProposal.students?.users?.full_name ?? 'this trainee';
      if (!await confirm({
        title: 'Approve and deploy this trainee?',
        message: `${trainee} will be placed at ${reviewCompanyLabel ?? selectedProposal.companies?.company_name ?? 'the selected company'} starting ${reviewForm.start_date}. The schedule is approved and the student is notified.`,
        confirmLabel: 'Approve & deploy',
      })) return;
    }

    setReviewSubmitting(true);
    const res = await reviewPracticumSchedule(selectedProposal.schedule_id, action, {
      company_id: reviewForm.company_id,
      branch_id: reviewForm.branch_id,
      supervisor_id: reviewForm.supervisor_id,
      start_date: reviewForm.start_date,
      end_date: reviewForm.end_date,
      feedback: reviewForm.feedback,
      deviation_reason: reviewReason,
    });
    setReviewSubmitting(false);

    if (res.error) {
      setReviewError(res.error.message);
      return;
    }

    setReviewModalOpen(false);
    loadProposals(proposalsFilter);
    loadAssignments();
  }

  const total = groups.reduce((n, g) => n + g.count, 0);
  const companyIds = groups.map((g) => g.company_id);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Trainee Placements</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage company assignments and review student practicum schedule commitments
          </p>
        </div>
        <Button onClick={openCreate}>+ Direct Assignment</Button>
      </div>

      {confirmDialog}
      {error && (
        <div className="mb-4">
          <Alert type="error" message={error} />
        </div>
      )}

      {/* Tabs navigation */}
      <div className="flex items-center gap-2 border-b border-slate-200 mb-6">
        <button
          onClick={() => setActiveTab('assignments')}
          className={`pb-3 px-4 text-sm font-semibold transition-colors border-b-2 relative ${
            activeTab === 'assignments'
              ? 'border-[var(--cdm-green)] text-[var(--cdm-green)]'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          Active Deployments ({total})
        </button>
        <button
          onClick={() => setActiveTab('proposals')}
          className={`pb-3 px-4 text-sm font-semibold transition-colors border-b-2 relative flex items-center gap-2 ${
            activeTab === 'proposals'
              ? 'border-[var(--cdm-green)] text-[var(--cdm-green)]'
              : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <span>Practicum Schedule Proposals</span>
          {proposals.filter(p => p.status === 'pending').length > 0 && (
            <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-amber-500 text-white animate-pulse">
              {proposals.filter(p => p.status === 'pending').length}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'assignments' ? (
        <>
          <div className="mb-3"><SearchBox value={searchText} onChange={setSearchText} placeholder="Search student name or ID..." /></div>
          {groups.length > 1 && (
            <div className="mb-3 flex justify-end gap-2">
              <Button variant="outline" onClick={() => fold.setAll(companyIds, true)}>Expand all</Button>
              <Button variant="outline" onClick={() => fold.setAll(companyIds, false)}>Collapse all</Button>
            </div>
          )}
          {loading && groups.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex items-center justify-center py-20 text-slate-400 text-sm">Loading...</div>
          ) : groups.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm flex flex-col items-center justify-center py-20 text-slate-400">
              <ClipboardCheck className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
              <p className="text-sm">{search ? 'No assignments match your search.' : 'No assignments recorded yet.'}</p>
            </div>
          ) : (
            <div className="space-y-3">
              {groups.map((g) => (
                <CollapsibleGroup
                  key={g.company_id}
                  title={g.company_name}
                  summary={`${g.count} ${g.count === 1 ? 'assignment' : 'assignments'}`}
                  badge={g.active > 0 ? <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">{g.active} active</span> : undefined}
                  // Companies with active placements start open; a search opens every match without changing what was folded.
                  open={fold.isOpen(g.company_id, g.active > 0)}
                  onToggle={() => fold.toggle(g.company_id, g.active > 0)}
                >
                  <AssignmentGroupRows
                    companyId={g.company_id}
                    search={search}
                    refreshKey={refreshKey}
                    onComplete={(id) => handleStatusChange(id, 'completed')}
                    onTerminate={(id) => handleStatusChange(id, 'terminated')}
                    onReopen={handleReopen}
                    onStudentStatus={handleStudentStatusChange}
                  />
                </CollapsibleGroup>
              ))}
            </div>
          )}
        </>
      ) : (
        /* Schedule Proposals Tab */
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200">
            <div className="text-xs text-slate-600">
              Student-submitted schedule proposals are cleared once all {GATEWAY_DOCUMENT_SPECS.length} pre-deployment requirements are approved.
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => { setProposalsFilter('pending'); loadProposals('pending'); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  proposalsFilter === 'pending'
                    ? 'bg-[var(--cdm-green)] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                Pending Review
              </button>
              <button
                onClick={() => { setProposalsFilter('all'); loadProposals('all'); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  proposalsFilter === 'all'
                    ? 'bg-[var(--cdm-green)] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                All History ({proposalsTotal})
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {proposalsLoading ? (
              <div className="flex items-center justify-center py-20 text-slate-400 text-sm">Loading proposals...</div>
            ) : proposals.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                <Calendar className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
                <p className="text-sm">No practicum schedule proposals found.</p>
              </div>
            ) : (
              <div className="overflow-x-auto" role="region" aria-label="Practicum schedule proposals" tabIndex={0}>
              <table className="table-cards w-full min-w-[900px] text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/50">
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Student</th>
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Proposed HTE</th>
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Modality</th>
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Days & Commitment</th>
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Proposed Timeline</th>
                    <th className="text-left px-5 py-3.5 font-medium text-slate-500">Status</th>
                    <th className="px-5 py-3.5 text-right font-medium text-slate-500">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {proposals.map(p => {
                    const daysStr = (p.work_days || []).map(d => DAY_NAMES[d]).join(', ');
                    const statusColors: Record<string, string> = {
                      pending: 'bg-amber-100 text-amber-800 border-amber-200',
                      approved: 'bg-emerald-100 text-emerald-800 border-emerald-200',
                      rejected: 'bg-rose-100 text-rose-800 border-rose-200',
                      modified: 'bg-blue-100 text-blue-800 border-blue-200',
                    };

                    return (
                      <tr key={p.schedule_id} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-3">
                            <Avatar name={p.students?.users?.full_name || 'Student'} url={p.students?.user_id ? proposalPhotos[p.students.user_id] : null} sizeClass="h-10 w-10" textClass="text-base" tintClass={STUDENT_AVATAR_TINT} />
                            <div>
                              <p className="font-medium text-slate-900">{p.students?.users?.full_name}</p>
                              <p className="text-xs text-slate-500 tabular-nums">{p.students?.student_number} • {p.students?.course}</p>
                            </div>
                          </div>
                        </td>
                        <td data-label="HTE" className="px-5 py-4">
                          <p className="text-slate-800 font-medium">
                            {p.companies?.company_name || p.custom_company_name || 'Not specified'}
                          </p>
                          {p.companies?.address && (
                            <p className="text-xs text-slate-400 line-clamp-1">{p.companies.address}</p>
                          )}
                        </td>
                        <td data-label="Modality" className="px-5 py-4">
                          <span className="capitalize px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                            {p.work_modality}
                          </span>
                        </td>
                        <td data-label="Schedule" className="px-5 py-4">
                          <div className="space-y-0.5">
                            <p className="text-xs font-semibold text-slate-700">{daysStr || 'None'}</p>
                            <p className="text-xs text-slate-500">
                              {p.time_in} - {p.time_out} ({p.daily_hours}h/day • {p.weekly_hours}h/wk)
                            </p>
                          </div>
                        </td>
                        <td data-label="Timeline" className="px-5 py-4 text-xs text-slate-600">
                          <div>Start: <span className="font-medium text-slate-800">{p.start_date}</span></div>
                          {p.end_date && <div>End: <span className="font-medium text-slate-800">{p.end_date}</span></div>}
                        </td>
                        <td data-label="Status" className="px-5 py-4">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-bold border ${statusColors[p.status] || 'bg-slate-100 text-slate-600'}`}>
                            {p.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Button
                            variant={p.status === 'pending' ? 'primary' : 'outline'}
                            onClick={() => openReviewProposal(p)}
                            className="text-xs py-1.5 px-3"
                          >
                            {p.status === 'pending' ? 'Review & Deploy' : 'View Details'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Review & Deploy Proposal Modal */}
      <Modal
        title="Review Practicum Commitment & Deploy Trainee"
        open={reviewModalOpen}
        onClose={() => setReviewModalOpen(false)}
      >
        {selectedProposal && (
          <div className="space-y-4">
            {reviewError && <Alert type="error" message={reviewError} />}

            {/* Trainee Card */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-800 text-sm">{selectedProposal.students?.users?.full_name}</span>
                <span className="px-2 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--cdm-green)_18%,transparent)] text-[var(--cdm-green)] font-bold border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                  Requirements Cleared ✓
                </span>
              </div>
              <p className="text-slate-500">
                {selectedProposal.students?.student_number} • {selectedProposal.students?.course}
              </p>
            </div>

            {/* CHED CMO 104 Commitment Snapshot */}
            <div className="p-3.5 bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] rounded-xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--cdm-green)] uppercase tracking-wider">
                  Schedule Rules Summary
                </span>
                <span className="text-xs font-semibold text-[var(--cdm-green)] bg-white px-2 py-0.5 rounded-full border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                  {selectedProposal.work_modality.toUpperCase()}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-white p-2 rounded-lg border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                  <span className="text-slate-500 block">Daily Shift:</span>
                  <span className="font-bold text-slate-800">{selectedProposal.time_in} - {selectedProposal.time_out}</span>
                  <span className="text-xs text-[var(--cdm-green)] block">({selectedProposal.daily_hours} hrs/day • ≤ 8.0 limit)</span>
                </div>
                <div className="bg-white p-2 rounded-lg border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                  <span className="text-slate-500 block">Weekly Commitment:</span>
                  <span className="font-bold text-slate-800">
                    {(selectedProposal.work_days || []).map(d => DAY_NAMES[d]).join(', ')}
                  </span>
                  <span className="text-xs text-[var(--cdm-green)] block">({selectedProposal.weekly_hours} hrs/wk • ≤ 40.0 limit)</span>
                </div>
              </div>
              {selectedProposal.student_notes && (
                <div className="text-xs text-slate-600 bg-white/70 p-2 rounded-lg">
                  <span className="font-medium text-slate-700">Trainee Notes:</span> &ldquo;{selectedProposal.student_notes}&rdquo;
                </div>
              )}
            </div>

            {/* Host Training Establishment Selection */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Host Training Establishment (HTE)
              </label>
              {selectedProposal.custom_company_name && !selectedProposal.company_id && (
                <p className="text-xs text-amber-700 bg-amber-50 p-2 rounded-lg border border-amber-200 mb-1">
                  Student indicated custom partner: <strong className="font-bold">{selectedProposal.custom_company_name}</strong>. Please select the matching registered company or register it first.
                </p>
              )}
              <CompanyPicker openOnly label="" value={reviewForm.company_id} valueLabel={reviewCompanyLabel ?? selectedProposal.companies?.company_name ?? ''} onChange={(id) => handleReviewCompanyChange(id)} />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Approved HTE Branch</label>
              <SearchableSelect aria-label="Approved HTE Branch" required placeholder="Select approved branch" searchPlaceholder="Search branches…"
                disabled={!reviewForm.company_id} value={reviewForm.branch_id} onChange={id => setReviewForm(f => ({ ...f, branch_id: id }))}
                emptyText="No approved branches."
                options={reviewBranches.map(b => ({ value: b.branch_id, label: b.branch_name, sublabel: b.address }))} />
            </div>

            {/* Capacity tracker */}
            {reviewCapacity && (
              <div className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                reviewCapacity.atCapacity ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] text-[var(--cdm-green)]'
              }`}>
                <span className="font-semibold">Company Intern Capacity:</span>
                <span className="font-bold px-2 py-0.5 rounded-full bg-white border border-current shadow-xs">
                  {reviewCapacity.active} / {reviewCapacity.limit} Slots Filled
                </span>
              </div>
            )}

            {/* Designated Supervisor */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Designated Company Supervisor
              </label>
              <SearchableSelect aria-label="Designated supervisor" required placeholder="Select industry supervisor" searchPlaceholder="Search supervisors…"
                disabled={!reviewForm.company_id} value={reviewForm.supervisor_id} onChange={id => setReviewForm(f => ({ ...f, supervisor_id: id }))}
                emptyText="No supervisors for this company."
                options={reviewSupervisors.map(s => ({ value: s.supervisor_id, label: s.full_name, sublabel: s.position }))} />
            </div>

            <PlacementBasisCard studentId={selectedProposal.student_id} companyId={reviewForm.company_id} supervisorId={reviewForm.supervisor_id}
              reason={reviewReason} onReason={setReviewReason}
              onSuggestCompany={(id, name) => { setReviewCompanyLabel(name); void handleReviewCompanyChange(id); }}
              onSuggestSupervisor={id => setReviewForm(f => ({ ...f, supervisor_id: id }))} />

            {/* Placement Dates */}
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Placement Start Date"
                type="date"
                value={reviewForm.start_date}
                onChange={e => setReviewForm(f => ({ ...f, start_date: e.target.value }))}
                required
              />
              <Input
                label="End Date (optional, at most 5 months after start)"
                type="date"
                value={reviewForm.end_date}
                onChange={e => setReviewForm(f => ({ ...f, end_date: e.target.value }))}
              />
            </div>

            {/* OJT Coordinator Feedback */}
            <div className="flex flex-col gap-1">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                OJT Coordinator Feedback / Remarks
              </label>
              <textarea
                value={reviewForm.feedback}
                onChange={e => setReviewForm(f => ({ ...f, feedback: e.target.value }))}
                placeholder="Optional notes or instructions for the trainee..."
                rows={2}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[var(--cdm-green)]"
              />
            </div>

            {/* Action buttons */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-3 border-t border-slate-200">
              <div className="flex gap-2 w-full sm:w-auto">
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => handleProposalDecision('reject')}
                  disabled={reviewSubmitting}
                  className="text-rose-600 border-rose-200 hover:bg-rose-50 text-xs"
                >
                  Reject Proposal
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => handleProposalDecision('modify')}
                  disabled={reviewSubmitting}
                  className="text-amber-700 border-amber-200 hover:bg-amber-50 text-xs"
                >
                  Request Changes
                </Button>
              </div>
              <div className="flex gap-2 w-full sm:w-auto justify-end">
                <Button variant="ghost" type="button" onClick={() => setReviewModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  loading={reviewSubmitting}
                  onClick={() => handleProposalDecision('approve')}
                >
                  Approve & Deploy Trainee
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Manual / Direct Assignment Modal */}
      <Modal title="Deploy Trainee to Partner Establishment" open={modalOpen} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleCreate} className="space-y-4">
          {formError && <Alert type="error" message={formError} />}

          {/* Student */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-slate-700">Trainee</label>
            <TraineePicker students={students} value={form.student_id} onChange={id => setForm(f => ({ ...f, student_id: id }))} />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-slate-700">Approved HTE Branch</label>
            <SearchableSelect aria-label="Approved HTE Branch" required placeholder="Select approved branch" searchPlaceholder="Search branches…"
                disabled={!form.company_id} value={form.branch_id} onChange={id => setForm(f => ({ ...f, branch_id: id }))}
                emptyText="No approved branches."
                options={branches.map(b => ({ value: b.branch_id, label: b.branch_name, sublabel: b.address }))} />
          </div>

          {/* Gateway Compliance Warning */}
          {(() => {
            const selectedStudent = students.find(s => s.student_id === form.student_id);
            if (!selectedStudent) return null;
            if (!selectedStudent.is_gateway_cleared) {
              return (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
                  <p className="font-bold flex items-center gap-1.5 text-amber-800">
                    <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" /> Pre-deployment Requirements Incomplete ({selectedStudent.gateway_approved_count}/{GATEWAY_DOCUMENT_SPECS.length})
                  </p>
                  <p className="text-amber-800">
                    This trainee cannot be deployed yet. Missing/unapproved credentials:
                  </p>
                  <p className="font-semibold text-rose-700 pl-2 border-l-2 border-rose-300">
                    {selectedStudent.missing_gateway_documents.join(', ')}
                  </p>
                  <p className="text-xs text-amber-700 pt-1">
                    Please approve these documents under the Submissions portal before creating an assignment.
                  </p>
                </div>
              );
            }
            return (
              <div className="p-2.5 bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] rounded-xl text-xs text-[var(--cdm-green)] flex items-center gap-2">
                <span className="text-[var(--cdm-green)] font-bold">✓</span>
                <span className="font-semibold">Pre-deployment Requirements complete: all 4 approved.</span>
              </div>
            );
          })()}

          {/* Company */}
          <div className="flex flex-col gap-1">
            <CompanyPicker openOnly label="Host Training Establishment (HTE)" value={form.company_id} valueLabel={formCompanyLabel} onChange={(id) => handleCompanyChange(id)} />
          </div>

          {/* Live Capacity Indicator */}
          {capacity && (
            <div className={`p-3 rounded-xl border text-xs flex items-center justify-between transition-all ${
              capacity.atCapacity ? 'bg-amber-50/80 border-amber-200 text-amber-900' : 'bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] text-[var(--cdm-green)]'
            }`}>
              <span className="font-semibold">Current Active Trainees:</span>
              <span className="font-bold px-2.5 py-0.5 rounded-full bg-white border border-current shadow-xs">
                {capacity.active} / {capacity.limit} Slots Filled
              </span>
            </div>
          )}

          {/* Supervisor */}
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-slate-700">Designated Industry Supervisor</label>
            <SearchableSelect aria-label="Designated supervisor" required placeholder="Select supervisor" searchPlaceholder="Search supervisors…"
                disabled={!form.company_id} value={form.supervisor_id} onChange={id => setForm(f => ({ ...f, supervisor_id: id }))}
                emptyText="No supervisors for this company."
                options={supervisors.map(s => ({ value: s.supervisor_id, label: s.full_name, sublabel: s.position }))} />
          </div>

          <PlacementBasisCard studentId={form.student_id} companyId={form.company_id} supervisorId={form.supervisor_id}
            reason={formReason} onReason={setFormReason}
            onSuggestCompany={(id, name) => { setFormCompanyLabel(name); void handleCompanyChange(id); }}
            onSuggestSupervisor={id => setForm(f => ({ ...f, supervisor_id: id }))} />

          {/* Start Date */}
          <Input
            label="Placement Start Date"
            type="date"
            value={form.start_date}
            onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))}
            required
          />

          {/* End Date */}
          <Input
            label="End Date (optional, at most 5 months after start)"
            type="date"
            value={form.end_date}
            onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))}
            required
          />

          {(() => {
            const selectedStudent = students.find(s => s.student_id === form.student_id);
            const isBlocked = selectedStudent && !selectedStudent.is_gateway_cleared;

            return (
              <div className="flex justify-end gap-3 pt-2">
                <Button variant="ghost" type="button" onClick={() => setModalOpen(false)}>Cancel</Button>
                <Button
                  type="submit"
                  loading={saving}
                  disabled={Boolean(isBlocked)}
                  className={isBlocked ? 'opacity-50 cursor-not-allowed bg-slate-400' : ''}
                >
                  {isBlocked ? 'Requirements Clearance Required (4/4)' : 'Confirm Deployment'}
                </Button>
              </div>
            );
          })()}
        </form>
      </Modal>
    </div>
  );
}

