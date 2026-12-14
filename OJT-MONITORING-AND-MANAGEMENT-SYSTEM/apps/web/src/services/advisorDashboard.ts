'use server';

import { getAdvisor } from '@/src/lib/actor';
import { advisorOwnsStudent } from '@/src/lib/advisor-actor';
import { getServiceClient } from '@/src/lib/supabase/service';
import { isoDate } from '@/src/lib/manila-date';
import {
  classifyAdvisee, getRequirementSteps, resolveRequiredHours, SUPERVISOR_REVIEW_REPORT_TYPES,
  type AdviseePhase, type AppResult, type RequirementState,
} from '@ojt/shared';

export type AdviseeFilter = 'all' | 'pre_deployment' | 'deployed' | 'attention';

export interface AdviseeRow {
  student_id: string;
  full_name: string;
  student_number: string;
  course: string;
  section: string | null;
  company_name: string | null;
  supervisor_name: string | null;
  docs: { id: string; name: string; state: RequirementState }[];
  completed_hours: number;
  required_hours: number;
  percent: number;
  last_time_in: string | null;
  phase: AdviseePhase;
  needs_attention: boolean;
  reasons: string[];
}

export interface AdvisorSummary { total: number; pre_deployment: number; deployed: number; needs_attention: number }

export interface AdviseeDocument {
  id: string; name: string; state: RequirementState;
  report_id: string | null; file_path: string | null; remarks: string | null;
  advisor_feedback: string | null; submitted_at: string | null;
}

/** A Weekly Journal the student submitted, with the Supervisor's decision. Read-only for the Advisor. */
export interface AdviseeJournal {
  report_id: string; report_type: string; submitted_at: string | null; file_path: string | null;
  decision: 'approved' | 'returned' | null; supervisor_feedback: string | null;
}

export interface AdviseeDetail {
  student_id: string; full_name: string; student_number: string; course: string; section: string | null;
  documents: AdviseeDocument[];
  journals: AdviseeJournal[];
  attendance: { attendance_date: string; time_in: string | null; time_out: string | null; verification_status: string; credited_hours: number | null }[];
}

const denied = { code: 'FORBIDDEN' as const, message: 'Access denied.' };
const failed = (message: string) => ({ code: 'SERVER_FAILURE' as const, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Matches the four documents (and their legacy spellings); getRequirementSteps does the exact matching.
const DOC_FILTER = ['resume', 'placement', 'endorsement', 'acceptance', 'waiver', 'consent', 'parental']
  .map(word => `report_type.ilike.%${word}%`).join(',');

const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null);

/**
 * The Advisor's advisees with document pills, hours and flags. Everything is read with the Advisor's own
 * session (row-level security limits it to active advisees); the service client only adds company and Supervisor names.
 * shortcut: all advisees are loaded and filtered in memory (an Advisor has dozens, not thousands); page in SQL if that changes.
 */
export async function getAdvisorDashboard(
  page = 1, pageSize = 20, opts: { search?: string; filter?: AdviseeFilter; section?: string } = {},
): Promise<AppResult<{ summary: AdvisorSummary; sections: string[]; items: AdviseeRow[]; total: number }>> {
  const { supabase, user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };

  const { data: links, error: linkError } = await supabase.from('advisor_students')
    .select('student_id').eq('advisor_user_id', user.id).is('ended_at', null);
  if (linkError) return { data: null, error: failed('Your advisees could not be loaded.') };
  const ids = (links ?? []).map(link => link.student_id as string);
  const empty = { summary: { total: 0, pre_deployment: 0, deployed: 0, needs_attention: 0 }, sections: [], items: [], total: 0 };
  if (!ids.length) return { data: empty, error: null };

  const [students, reports, assignments, progress, lastIn] = await Promise.all([
    supabase.from('students').select('student_id, student_number, course, section, required_hours, users!inner(full_name, account_status)')
      .in('student_id', ids).eq('users.account_status', 'active'),
    supabase.from('reports').select('student_id, report_id, report_type, status, submission_date, remarks').in('student_id', ids).or(DOC_FILTER),
    supabase.from('student_assignments').select('student_id, assignment_status, start_date, company_id, supervisor_id')
      .in('student_id', ids).order('start_date', { ascending: false }),
    supabase.from('internship_progress').select('student_id, completed_hours').in('student_id', ids),
    supabase.rpc('advisee_last_time_in'),
  ]);
  if (students.error || reports.error || assignments.error || progress.error || lastIn.error)
    return { data: null, error: failed('Your advisees could not be loaded.') };

  const latest = new Map<string, any>();
  for (const a of assignments.data ?? []) { // newest first; an active placement always wins
    const current = latest.get(a.student_id);
    if (!current || (a.assignment_status === 'active' && current.assignment_status !== 'active')) latest.set(a.student_id, a);
  }
  const service = getServiceClient();
  const companyIds = [...new Set([...latest.values()].map(a => a.company_id).filter(Boolean))];
  const supervisorIds = [...new Set([...latest.values()].map(a => a.supervisor_id).filter(Boolean))];
  const [companies, supervisors] = await Promise.all([
    companyIds.length ? service.from('companies').select('company_id, company_name').in('company_id', companyIds) : { data: [], error: null },
    supervisorIds.length ? service.from('supervisors').select('supervisor_id, users(full_name)').in('supervisor_id', supervisorIds) : { data: [], error: null },
  ]);
  if (companies.error || supervisors.error) return { data: null, error: failed('Your advisees could not be loaded.') };
  const companyName = new Map((companies.data ?? []).map((c: any) => [c.company_id, c.company_name as string]));
  const supervisorName = new Map((supervisors.data ?? []).map((s: any) => [s.supervisor_id, one<{ full_name: string }>(s.users)?.full_name ?? null]));
  const hours = new Map<string, number>((progress.data ?? []).map((p): [string, number] => [p.student_id, Number(p.completed_hours) || 0]));
  const lastTimeIn = new Map<string, string>((lastIn.data ?? []).map((r: any): [string, string] => [r.student_id, r.last_time_in]));
  const today = isoDate(new Date());

  const rows: AdviseeRow[] = (students.data ?? []).map((s: any) => {
    const assignment = latest.get(s.student_id);
    const steps = getRequirementSteps((reports.data ?? []).filter(r => r.student_id === s.student_id));
    const required = resolveRequiredHours(s.required_hours, s.course);
    const completed = hours.get(s.student_id) ?? 0;
    const status = classifyAdvisee({
      steps, assignmentStatus: assignment?.assignment_status ?? null, assignmentStart: assignment?.start_date ?? null,
      lastTimeIn: lastTimeIn.get(s.student_id) ?? null, today, completedHours: completed, requiredHours: required,
    });
    return {
      student_id: s.student_id, full_name: one<{ full_name: string }>(s.users)?.full_name ?? '', student_number: s.student_number,
      course: s.course, section: s.section ?? null,
      company_name: assignment ? companyName.get(assignment.company_id) ?? null : null,
      supervisor_name: assignment ? supervisorName.get(assignment.supervisor_id) ?? null : null,
      docs: steps.map(step => ({ id: step.id, name: step.name, state: step.state })),
      completed_hours: completed, required_hours: required, percent: status.percent,
      last_time_in: lastTimeIn.get(s.student_id) ?? null,
      phase: status.phase, needs_attention: status.needsAttention, reasons: status.reasons,
    };
  });

  const summary: AdvisorSummary = {
    total: rows.length,
    pre_deployment: rows.filter(r => r.phase === 'pre_deployment').length,
    deployed: rows.filter(r => r.phase === 'deployed').length,
    needs_attention: rows.filter(r => r.needs_attention).length,
  };
  const q = (opts.search ?? '').trim().toLowerCase();
  const filter = opts.filter ?? 'all';
  const shown = rows
    .filter(r => !q || r.full_name.toLowerCase().includes(q) || r.student_number.toLowerCase().includes(q))
    .filter(r => !opts.section || r.section === opts.section)
    .filter(r => filter === 'all' || (filter === 'attention' ? r.needs_attention : r.phase === filter))
    .sort((a, b) => Number(b.needs_attention) - Number(a.needs_attention) || a.full_name.localeCompare(b.full_name));
  const from = (Math.max(1, page) - 1) * pageSize;
  const sections = [...new Set(rows.map(r => r.section).filter(Boolean) as string[])].sort();
  return { data: { summary, sections, items: shown.slice(from, from + pageSize), total: shown.length }, error: null };
}

/** Read-only profile for one advisee: the four documents with remarks and feedback, and recent attendance. */
export async function getAdviseeDetail(studentId: string): Promise<AppResult<AdviseeDetail>> {
  const { supabase, user, authorized } = await getAdvisor();
  if (!authorized || !user) return { data: null, error: denied };
  if (!UUID.test(studentId) || !(await advisorOwnsStudent(supabase, user.id, studentId))) return { data: null, error: denied };

  const [student, reports, journalRows, attendance] = await Promise.all([
    supabase.from('students').select('student_id, student_number, course, section, users!inner(full_name)').eq('student_id', studentId).maybeSingle(),
    supabase.from('reports').select('report_id, report_type, status, submission_date, remarks, advisor_feedback, file_path').eq('student_id', studentId).or(DOC_FILTER),
    // Weekly Journals are read-only for the Advisor; row-level security (advisor_read_advisee_reports) already allows the read.
    supabase.from('reports').select('report_id, report_type, submission_date, file_path, supervisor_decision, supervisor_feedback')
      .eq('student_id', studentId).in('report_type', [...SUPERVISOR_REVIEW_REPORT_TYPES]).order('submission_date', { ascending: false }).limit(60),
    // Advisors have no direct read on attendance rows (they hold GPS and selfie paths); this returns hours and times only.
    supabase.rpc('advisor_advisee_attendance', { p_student_id: studentId, p_limit: 30 }),
  ]);
  if (student.error || reports.error || journalRows.error || attendance.error || !student.data) return { data: null, error: failed('The advisee could not be loaded.') };

  const rows = reports.data ?? [];
  const documents = getRequirementSteps(rows).map((step): AdviseeDocument => {
    const row = rows.find(r => r.report_id === step.report_id);
    return {
      id: step.id, name: step.name, state: step.state, report_id: step.report_id, file_path: row?.file_path ?? null,
      remarks: step.remarks, advisor_feedback: row?.advisor_feedback ?? null, submitted_at: row?.submission_date ?? null,
    };
  });
  const s = student.data as any;
  return {
    data: {
      student_id: s.student_id, full_name: one<{ full_name: string }>(s.users)?.full_name ?? '', student_number: s.student_number,
      course: s.course, section: s.section ?? null, documents, attendance: attendance.data ?? [],
      journals: (journalRows.data ?? []).map((j): AdviseeJournal => ({
        report_id: j.report_id, report_type: j.report_type, submitted_at: j.submission_date ?? null, file_path: j.file_path ?? null,
        decision: j.supervisor_decision === 'approved' || j.supervisor_decision === 'returned' ? j.supervisor_decision : null,
        supervisor_feedback: j.supervisor_feedback ?? null,
      })),
    },
    error: null,
  };
}

/** Feedback never changes the document's status; the database function checks the advisor owns the student. */
export async function addDocumentFeedback(reportId: string, feedback: string): Promise<AppResult<null>> {
  const { supabase, authorized } = await getAdvisor();
  if (!authorized) return { data: null, error: denied };
  const text = (feedback ?? '').trim();
  if (!UUID.test(reportId) || !text || text.length > 2000)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Write feedback of up to 2000 characters.' } };
  const { error } = await supabase.rpc('advisor_add_document_feedback', { p_report_id: reportId, p_feedback: text });
  if (error) return { data: null, error: error.code === '42501' ? denied : failed('The feedback could not be saved.') };
  return { data: null, error: null };
}
