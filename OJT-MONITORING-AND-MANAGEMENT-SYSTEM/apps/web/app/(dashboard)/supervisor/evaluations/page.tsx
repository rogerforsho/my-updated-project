'use client';

import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { SUPERVISOR_PAGE } from '@/src/components/supervisor/pageWidth';
import Link from 'next/link';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { useEffect, useState, useCallback } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import Modal from '@/src/components/ui/Modal';
import { Badge } from '@/src/components/ui/Badge';
import { Star } from '@/src/components/ui/Icons';
import { SearchableSelect } from '@/src/components/ui/SearchableSelect';
import {
  createEvaluation, listAssignedStudentsForEvaluation, listEvaluationsForSupervisor, type EvaluationCandidate
} from '@/src/services/evaluations';
import {
  TRAINEE_CRITERIA, TRAINEE_EVALUATION_SECTIONS, TRAINEE_DIVISION_MAX, isTraineeFormScores, isValidTraineeRatings,
  scoreTraineeEvaluation, traineePoints, type TraineeRatings,
} from '@ojt/shared';

const defaultRatings = (): TraineeRatings => Object.fromEntries(TRAINEE_CRITERIA.map(c => [c.id, 4]));
const RATING_LABELS = ['', 'Poor', 'Fair', 'Satisfactory', 'Very Good', 'Excellent'];
const longDate = (d: string) => new Date(`${d}T00:00:00+08:00`).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' });

export default function SupervisorEvaluationsPage() {
  const [evaluations, setEvaluations] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [studentId, setStudentId] = useState('');
  const [feedback, setFeedback] = useState('');
  const [ratings, setRatings] = useState<TraineeRatings>(defaultRatings);
  const [division, setDivision] = useState('');
  const [field, setField] = useState('');
  const [certified, setCertified] = useState(false);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [students, setStudents] = useState<EvaluationCandidate[]>([]);
  const hoursLeft = (s: EvaluationCandidate) => Math.max(0, Math.round((s.required_hours - s.completed_hours) * 100) / 100);
  const isEligible = (s: EvaluationCandidate) => hoursLeft(s) === 0 && !s.already_evaluated;
  const eligibleCount = students.filter(isEligible).length;
  const photos = useStudentPhotos(students.map((x) => x.user_id));
  const picked = students.find(s => s.student_id === studentId);

  const computedTotalScore = scoreTraineeEvaluation(ratings);
  const commentRequired = Object.values(ratings).some(value => value < 3);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError('');
    const result = await listEvaluationsForSupervisor(p, pageSize, { search });
    setLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setEvaluations(result.data!.evaluations);
    setTotal(result.data!.total);
  }, [search, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  useEffect(() => {
    let mounted = true;
    const fetchData = async () => {
      if (!mounted) return;
      await load(page);
      const studentsResult = await listAssignedStudentsForEvaluation();
      if (mounted) setStudents(studentsResult.data ?? []);
    };
    fetchData();
    return () => { mounted = false; };
  }, [page, load]);

  const [draftRestored, setDraftRestored] = useState(false);

  // Restore draft when student is selected
  function handleStudentSelect(id: string) {
    setStudentId(id);
    setDraftRestored(false);
    if (!id) return;
    try {
      const saved = localStorage.getItem(`ojt_eval_draft_${id}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.feedback) setFeedback(parsed.feedback);
        if (isValidTraineeRatings(parsed.ratings)) setRatings(parsed.ratings);
        if (typeof parsed.division === 'string') setDivision(parsed.division);
        if (typeof parsed.field === 'string') setField(parsed.field);
        setDraftRestored(true);
      }
    } catch {}
  }

  // Auto-save draft on input change (debounced 1s)
  useEffect(() => {
    if (!studentId || !modalOpen) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(`ojt_eval_draft_${studentId}`, JSON.stringify({
          feedback,
          ratings,
          division,
          field,
          timestamp: new Date().toISOString(),
        }));
      } catch {}
    }, 1000);
    return () => clearTimeout(timer);
  }, [studentId, feedback, ratings, division, field, modalOpen]);

  function resetForm() {
    setFeedback(''); setRatings(defaultRatings()); setDivision(''); setField(''); setCertified(false);
  }

  async function handleSave() {
    setFormError('');
    if (!studentId) {
      setFormError('Please select a student to evaluate.');
      return;
    }
    if (!division.trim() || !field.trim()) {
      setFormError('Enter the division assigned and the field of training given.');
      return;
    }
    if (commentRequired && !feedback.trim()) {
      setFormError('A comment is required when any rating is below 3.');
      return;
    }
    if (!certified) {
      setFormError('Confirm that your answers are true and correct.');
      return;
    }

    setSaving(true);
    const result = await createEvaluation({
      student_id: studentId,
      division_assigned: division.trim(),
      field_of_training: field.trim(),
      feedback: feedback.trim(),
      ratings,
      certified,
    });
    setSaving(false);
    if (result.error) { setFormError(result.error.message); return; }

    // Clear saved draft on success
    try {
      localStorage.removeItem(`ojt_eval_draft_${studentId}`);
    } catch {}

    setModalOpen(false);
    setStudentId('');
    setFeedback('');
    resetForm();
    setDraftRestored(false);
    load(page);
    const refreshed = await listAssignedStudentsForEvaluation();
    if (refreshed.data) setStudents(refreshed.data);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  function getScoreBadge(score: number | null) {
    if (score === null) return <span className="text-slate-400">—</span>;
    if (score >= 90) return <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold">{score}% (Outstanding)</Badge>;
    if (score >= 80) return <Badge className="bg-teal-50 text-teal-700 border-teal-200 text-xs font-bold">{score}% (Very Satisfactory)</Badge>;
    if (score >= 75) return <Badge className="bg-amber-50 text-amber-700 border-amber-200 text-xs font-bold">{score}% (Satisfactory - Passed)</Badge>;
    return <Badge className="bg-red-50 text-red-700 border-red-200 text-xs font-bold">{score}% (Needs Improvement)</Badge>;
  }

  return (
    <div className={SUPERVISOR_PAGE}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Performance Evaluations</h1>
          <p className="text-sm text-slate-500 mt-0.5">One final evaluation per student, once they have finished their required practicum hours. Rate each competency on a 5-point scale; a comment is required for any rating below 3.</p>
        </div>
        <Button
          onClick={async () => {
            setStudentId('');
            setFeedback('');
            resetForm();
            setFormError('');
            setModalOpen(true);
            const res = await listAssignedStudentsForEvaluation();
            if (res.data) setStudents(res.data);
          }}
          className="bg-[#0A3824] hover:bg-[#092E1D] text-[var(--cdm-sand)] font-bold whitespace-nowrap shrink-0"
        >
          + Rate a Student
        </Button>
      </div>

      {error && <div className="mb-4"><Alert type="error" message={error} /></div>}

      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          aria-label="Search student name or number"
          value={searchText}
          onChange={e => setSearchText(e.target.value)}
          placeholder="Search student name or ID..."
          className="w-full sm:w-72 rounded-[4px] border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-teal-500"
        />
      </div>

      {students.some((x) => !x.already_evaluated) && (
        <section className="rounded-[4px] border border-slate-200 bg-white" aria-label="Awaiting final evaluation">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold text-slate-900">Awaiting final evaluation <span className="font-normal text-slate-500">({students.filter((x) => !x.already_evaluated).length})</span></h2>
          <ul className="divide-y divide-slate-100">
            {students.filter((x) => !x.already_evaluated).map((x) => (
              <li key={x.student_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="flex min-w-0 items-center gap-2.5"><Avatar name={x.full_name} url={photos[x.user_id]} sizeClass="h-8 w-8" textClass="text-xs" tintClass={STUDENT_AVATAR_TINT} /><span className="min-w-0"><Link href={`/supervisor/students/${x.student_id}`} className="font-medium text-slate-900 hover:underline">{x.full_name}</Link> <span className="font-mono text-xs text-slate-500">{x.student_number}</span></span></span>
                <span className="flex items-center gap-3">
                  <span className="text-xs tabular-nums text-slate-500">{Math.round(x.completed_hours)}/{x.required_hours} h</span>
                  {isEligible(x)
                    ? <button type="button" onClick={() => { resetForm(); setStudentId(x.student_id); setFormError(''); setModalOpen(true); }} className="rounded-[4px] bg-[#0A3824] px-3 py-1 text-xs font-semibold text-white hover:bg-[#092E1D] cursor-pointer">Evaluate</button>
                    : <span className="rounded-[3px] border border-slate-200 px-2 py-0.5 text-xs text-slate-600">{hoursLeft(x)} h left</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="bg-white rounded-[4px] border border-slate-200 overflow-hidden">
        {loading ? (
          <RowsLoading label="Loading evaluations" />
        ) : evaluations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-slate-400">
            <Star className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-700">{search ? 'No evaluations match your search' : 'No evaluations submitted yet'}</p>
            <p className="text-xs text-slate-400 mt-1">Submit competency ratings for your assigned students.</p>
          </div>
        ) : (
          <div className="overflow-x-auto" role="region" aria-label="Student evaluation records" tabIndex={0}>
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50 text-xs font-semibold text-slate-600 uppercase tracking-wider">
                <th className="text-left px-5 py-3.5">Student</th>
                <th className="text-left px-5 py-3.5">Stage</th>
                <th className="text-left px-5 py-3.5">Performance Rating</th>
                <th className="text-left px-5 py-3.5">Supervisor Feedback</th>
                <th className="text-left px-5 py-3.5">Date Submitted</th>
                <th className="text-left px-5 py-3.5">Form</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {evaluations.map(e => (
                <tr key={e.evaluation_id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-5 py-4">
                    <p className="font-bold text-slate-900">{e.students?.users?.full_name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">{e.students?.student_number} • {e.students?.course}</p>
                  </td>
                  <td className="px-5 py-4">
                    <Badge className={`text-xs font-extrabold ${
                      e.evaluation_type === 'midterm'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-[#0A3824]/10 text-[#0A3824] border-[#0A3824]/30'
                    }`}>
                      {e.evaluation_type === 'midterm' ? 'Midterm (legacy)' : 'Final'}
                    </Badge>
                  </td>
                  <td className="px-5 py-4">
                    {getScoreBadge(e.performance_score)}
                  </td>
                  <td className="px-5 py-4 text-slate-700 max-w-md">
                    <p className="line-clamp-2">{e.feedback}</p>
                  </td>
                  <td className="px-5 py-4 text-slate-500 text-xs font-medium">
                    {new Date(e.evaluation_date).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })}
                  </td>
                  <td className="px-5 py-4 text-xs">
                    {isTraineeFormScores(e.rubric_scores)
                      ? <a href={`/api/evaluations/${e.evaluation_id}/pdf?type=trainee`} download className="font-semibold text-emerald-800 underline">Download PDF</a>
                      : <span className="text-slate-400" title="Recorded with the older evaluation form; no PDF is available.">Legacy</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      <div className="mt-4"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { changePageSize(n); setPage(1); }} /></div>

      {/* Evaluation Form for Practicum Trainees */}
      <Modal
        title="Evaluation Form for Practicum Trainees"
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="xl"
        footer={
          <div className="flex items-center justify-between gap-3 w-full">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500 font-medium">Calculated Rating:</span>
              <span className="font-bold font-mono text-[#0A3824] text-sm">{computedTotalScore}%</span>
            </div>
            <div className="flex gap-2.5">
              <Button variant="ghost" onClick={() => setModalOpen(false)} className="px-4">
                Cancel
              </Button>
              <Button
                onClick={handleSave}
                loading={saving}
                disabled={!picked || !isEligible(picked)}
                className="bg-[#0A3824] hover:bg-[#092E1D] text-[var(--cdm-sand)] font-bold shadow-md px-5"
              >
                Submit Official Evaluation
              </Button>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {/* Trainee Selection */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">
              Assigned Student <span className="text-rose-500">*</span>
            </label>
            {students.length === 0 ? (
              <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex flex-col gap-1">
                <span className="font-bold flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  No Students Currently Assigned
                </span>
                <span className="text-amber-800/90 leading-relaxed">
                  You do not have any students assigned to your supervisor account yet, or your company assignment is pending confirmation from the OJT Coordinator.
                </span>
              </div>
            ) : (
              <SearchableSelect
                aria-label="Student to evaluate"
                value={studentId}
                onChange={handleStudentSelect}
                placeholder={`Select student (${eligibleCount} ready for final evaluation)`}
                searchPlaceholder="Search students…"
                emptyText="No students match."
                options={students.map(s => ({
                  value: s.student_id,
                  label: s.full_name,
                  sublabel: `${s.completed_hours} / ${s.required_hours} h${s.already_evaluated ? ' · Already evaluated' : hoursLeft(s) > 0 ? ` · ${hoursLeft(s)} h left` : ' · Ready'}`,
                  disabled: !isEligible(s),
                  disabledReason: s.already_evaluated ? 'Already evaluated.' : `${hoursLeft(s)} h left before the final evaluation.`,
                }))}
              />
            )}
            {students.length > 0 && eligibleCount === 0 && (
              <p className="text-xs text-amber-800">
                None of your students can be evaluated yet. A trainee is evaluated once their Credited Hours reach the required hours.
              </p>
            )}
            {picked && (
              <div className="text-xs text-slate-500">
                <div className="flex justify-between">
                  <span>{picked.completed_hours} / {picked.required_hours} Credited Hours</span>
                  <span>{hoursLeft(picked) === 0 ? 'Hours complete' : `${hoursLeft(picked)} h left`}</span>
                </div>
                <div className="mt-1 h-2 rounded-full bg-slate-100">
                  <div className="h-2 rounded-full bg-teal-600" style={{ width: `${Math.min(100, Math.round((picked.completed_hours / picked.required_hours) * 100))}%` }} />
                </div>
              </div>
            )}

            {draftRestored && (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center justify-between">
                <span>✓ Restored unsaved evaluation draft from your previous session.</span>
                <button
                  type="button"
                  onClick={() => {
                    setFeedback('');
                    resetForm();
                    setDraftRestored(false);
                    try { localStorage.removeItem(`ojt_eval_draft_${studentId}`); } catch {}
                  }}
                  className="text-xs text-emerald-700 underline font-semibold ml-2 hover:text-emerald-900"
                >
                  Discard Draft
                </button>
              </div>
            )}
          </div>

          {/* Part I: details the system already knows, plus the two the Supervisor fills in */}
          {picked && (
            <div className="p-4 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-3">
              <h4 className="text-xs font-black text-slate-900">PART I. Student-Trainee&apos;s information</h4>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div><dt className="inline font-bold text-slate-700">Name: </dt><dd className="inline text-slate-700">{picked.full_name}</dd></div>
                <div><dt className="inline font-bold text-slate-700">Program: </dt><dd className="inline text-slate-700">{picked.course}</dd></div>
                <div><dt className="inline font-bold text-slate-700">Company: </dt><dd className="inline text-slate-700">{picked.company_name || '-'}</dd></div>
                <div><dt className="inline font-bold text-slate-700">Total hours rendered: </dt><dd className="inline text-slate-700">{picked.completed_hours}</dd></div>
                <div className="sm:col-span-2"><dt className="inline font-bold text-slate-700">Inclusive dates of training: </dt><dd className="inline text-slate-700">{longDate(picked.start_date)} - {picked.end_date ? longDate(picked.end_date) : 'present'}</dd></div>
              </dl>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 text-xs font-bold text-slate-700">
                  Division assigned <span className="text-rose-500">*</span>
                  <input value={division} onChange={e => setDivision(e.target.value)} maxLength={TRAINEE_DIVISION_MAX} placeholder="e.g. IT Department"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#0A3824]" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-bold text-slate-700">
                  Field of training given <span className="text-rose-500">*</span>
                  <input value={field} onChange={e => setField(e.target.value)} maxLength={TRAINEE_DIVISION_MAX} placeholder="e.g. Web development"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-900 outline-none focus:ring-2 focus:ring-[#0A3824]" />
                </label>
              </div>
            </div>
          )}

          {/* Part II: the 15 criteria of the Evaluation Form for Practicum Trainees */}
          <div className="p-4 sm:p-5 rounded-2xl bg-slate-50/80 border border-slate-200/90 space-y-3.5 shadow-inner">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="text-xs font-black text-slate-900">PART II. Evaluation by the HTE Representative</h4>
              <span className="text-xs font-bold text-[#0A3824] bg-emerald-100/80 px-2.5 py-0.5 rounded-full border border-emerald-300">5-Point Scale</span>
            </div>
            {TRAINEE_EVALUATION_SECTIONS.map(section => (
              <div key={section.id} className="space-y-2">
                <h5 className="text-xs font-extrabold text-slate-800 uppercase">{section.id}. {section.title}</h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {section.criteria.map((criterion, i) => (
                    <div key={criterion.id} className="space-y-1 p-3 bg-white rounded-xl border border-slate-200/70">
                      <label htmlFor={`rating-${criterion.id}`} className="flex justify-between items-start gap-2 text-xs font-semibold text-slate-800">
                        <span>{i + 1}. {criterion.text}</span>
                        <span className="text-xs text-slate-400 shrink-0">{criterion.weight}%</span>
                      </label>
                      <select
                        id={`rating-${criterion.id}`}
                        value={ratings[criterion.id]}
                        onChange={e => setRatings(r => ({ ...r, [criterion.id]: Number(e.target.value) }))}
                        className={`w-full rounded-lg border px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[#0A3824] ${ratings[criterion.id] < 3 ? 'border-red-300 bg-red-50 text-red-800' : 'border-slate-200 bg-white text-slate-900'}`}
                      >
                        {[5, 4, 3, 2, 1].map(r => <option key={r} value={r}>{r} - {RATING_LABELS[r]} ({traineePoints(criterion.weight, r)} / {criterion.weight})</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            ))}

            {/* Composite Score Card */}
            <div className="p-3.5 rounded-xl bg-white border border-[#0A3824]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-xs">
              <div>
                <span className="text-xs font-bold text-slate-800">Total Rating:</span>
                <p className="text-xs text-slate-500">Weighted total of all 15 criteria, out of 100%</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-black font-mono text-[#0A3824]">{computedTotalScore}%</span>
                <span className={`text-xs font-extrabold px-2.5 py-1 rounded-full border ${
                  computedTotalScore >= 90 ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                  computedTotalScore >= 80 ? 'bg-teal-50 text-teal-700 border-teal-200' :
                  computedTotalScore >= 75 ? 'bg-amber-50 text-amber-700 border-amber-200' :
                  'bg-red-50 text-red-700 border-red-200'
                }`}>
                  {computedTotalScore >= 90 ? 'Outstanding' :
                   computedTotalScore >= 80 ? 'Very Satisfactory' :
                   computedTotalScore >= 75 ? 'Satisfactory' : 'Needs Improvement'}
                </span>
              </div>
            </div>
          </div>

          {/* Qualitative Feedback */}
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-bold text-slate-700">
              Recommendations for the Trainee&apos;s Further Growth {commentRequired && <span className="text-rose-500">*</span>}
            </label>
            <p className={`text-xs ${commentRequired ? 'text-red-700 font-semibold' : 'text-slate-500'}`}>
              {commentRequired ? 'Required: at least one rating is below 3. Explain the low rating.' : 'Optional when every rating is 3 or higher. Required for any rating below 3.'}
            </p>
            <textarea
              value={feedback}
              onChange={e => setFeedback(e.target.value)}
              rows={3}
              placeholder="Detail the trainee's technical strengths, key contributions during their practicum shift, and recommended areas for continuous improvement..."
              className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#0A3824] shadow-xs"
              required={commentRequired}
              aria-required={commentRequired}
            />
          </div>

          <label className="flex items-start gap-2 text-xs text-slate-700">
            <input type="checkbox" checked={certified} onChange={e => setCertified(e.target.checked)} className="mt-0.5" />
            <span>Certified true and correct. This replaces the signature on the paper form; you cannot change the evaluation after you submit it.</span>
          </label>

          {formError && <Alert type="error" message={formError} />}
        </div>
      </Modal>
    </div>
  );
}
