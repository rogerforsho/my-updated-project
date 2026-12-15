'use server';

import { getTrustedActor } from '@/src/lib/trusted-actor';

import { createClient } from '@/src/lib/supabase/server';
import { canManageDepartmentRecord, canManageDepartmentStudent } from '@/src/lib/department-scope';
import { getServiceClient } from '@/src/lib/supabase/service';
import { recordAuditEvent } from '@/src/lib/audit';
import { validateUploadedBytes } from '@/src/lib/uploadValidation';
import { authActionLimit } from '@/src/services/auth/internal';
import { BUNDLE_EXTENSIONS, BUNDLE_MAX_BYTES, WEEKLY_JOURNAL_MAX_BYTES, WEEKLY_JOURNAL_TYPE, GATEWAY_DOCUMENT_SPECS, LEGACY_GATEWAY_DOCUMENT_SPECS, describeReportType, getGatewayStatus, getRequirementSteps, isBundleType, isCoordinatorReviewType, STUDENT_REPORT_TYPES, SUPERVISOR_REVIEW_REPORT_TYPES, matchesDoc } from '@ojt/shared';
import type { PlacementDetails, RequirementState } from '@ojt/shared';
import type { AppResult, DbReport } from '@ojt/shared';



export interface ReportWithStudent extends DbReport {
  students: {
    user_id?: string; // for the Profile Photo; only the Supervisor list selects it
    student_number: string;
    course: string;
    users: { full_name: string };
  };
}

export interface ReportInput {
  report_type: string;
  file_path: string;
  remarks?: string;
}

export async function listStudentReports(page = 1, pageSize = 20): Promise<AppResult<{ reports: DbReport[]; total: number }>> {
  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Student' || profile?.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const { data: student } = await supabase.from('students').select('student_id').eq('user_id', user.id).single();
  if (!student) return { data: null, error: { code: 'NOT_FOUND', message: 'Student profile not found.' } };

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, error, count } = await supabase
    .from('reports')
    .select('*', { count: 'exact' })
    .eq('student_id', student.student_id)
    .order('submission_date', { ascending: false })
    .range(from, to);

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load reports.' } };

  return { data: { reports: (data ?? []) as DbReport[], total: count ?? 0 }, error: null };
}

export async function submitReport(input: ReportInput): Promise<AppResult<null>> {
  if (!STUDENT_REPORT_TYPES.includes(input.report_type?.trim() || '')) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Choose a supported report type.' } };
  if (!input.file_path?.trim()) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'File path is required.' } };

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Student' || profile?.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const limitError = await authActionLimit('report_submit', user.id, 10, 3600, 'user');
  if (limitError) return { data: null, error: limitError };

  const filePath = input.file_path.trim();
  const ownedUploadPath = new RegExp(`^${user.id}/reports/[0-9a-f-]{36}\\.pdf$`, 'i');
  if (!ownedUploadPath.test(filePath))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Uploaded document path is invalid.' } };

  const storage = supabase.storage.from('private-documents');
  const removeUpload = () => getServiceClient().storage.from('private-documents').remove([filePath]);
  const { data: uploadedFile, error: downloadError } = await storage.download(filePath);
  if (downloadError || !uploadedFile)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Upload the document again before submitting it.' } };
  const maxBytes = input.report_type.trim() === WEEKLY_JOURNAL_TYPE ? WEEKLY_JOURNAL_MAX_BYTES : BUNDLE_MAX_BYTES;
  if (uploadedFile.size > maxBytes) {
    await removeUpload();
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: `PDF exceeds the ${maxBytes / (1024 * 1024)} MB limit for this document.` } };
  }
  const checked = validateUploadedBytes(
    new Uint8Array(await uploadedFile.arrayBuffer()),
    filePath.split('/').at(-1) || '',
    uploadedFile.type,
    BUNDLE_EXTENSIONS,
    maxBytes
  );
  if (checked.error || !checked.data) {
    await removeUpload();
    return { data: null, error: checked.error };
  }

  const { data: student } = await supabase.from('students').select('student_id').eq('user_id', user.id).single();
  if (!student) {
    await removeUpload();
    return { data: null, error: { code: 'NOT_FOUND', message: 'Student profile not found.' } };
  }

  const { data: report, error } = await getServiceClient().from('reports').insert({
    student_id: student.student_id,
    report_type: input.report_type.trim(),
    file_path: filePath,
    status: 'submitted',
    remarks: input.remarks?.trim() ?? null,
  }).select('report_id').single();

  if (error) {
    await removeUpload();
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to submit report.' } };
  }

  await recordAuditEvent({
    actor_user_id: user.id,
    action: 'REPORT_SUBMITTED',
    entity_type: 'report',
    entity_id: report.report_id,
    details: { report_type: input.report_type, file_path: input.file_path },
  });

  return { data: null, error: null };
}

export async function listReportsForCoordinator(page = 1, pageSize = 20, status?: string): Promise<AppResult<{ reports: ReportWithStudent[]; total: number }>> {
  const { supabase, profile } = await getTrustedActor();
  if (!profile || profile.role !== 'Coordinator' || profile.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from('reports')
    .select(`*, students ( user_id, student_number, course, users ( full_name ) )`, { count: 'exact' })
    .order('submission_date', { ascending: false })
    .range(from, to);
  if (status && status !== 'all') query = query.eq('status', status);
  const { data, error, count } = await query;

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load reports.' } };

  return { data: { reports: (data ?? []) as ReportWithStudent[], total: count ?? 0 }, error: null };
}

// One row per workflow status with its true report count, so folded groups need no row load.
// shortcut: counts in JS from one column, fine for a department-sized feed; move to a SQL group-by past ~1000 reports.
export async function listReportGroups(): Promise<AppResult<{ groups: Array<{ status: string; count: number }> }>> {
  const { supabase, profile } = await getTrustedActor();
  if (!profile || profile.role !== 'Coordinator' || profile.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const { data, error } = await supabase.from('reports').select('status').limit(5000);
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load report groups.' } };

  const counts = new Map<string, number>();
  for (const row of data ?? []) counts.set(row.status, (counts.get(row.status) ?? 0) + 1);
  // 'submitted' (waiting for review) always comes first.
  const groups = [...counts].map(([status, count]) => ({ status, count }))
    .sort((a, b) => (a.status === 'submitted' ? -1 : b.status === 'submitted' ? 1 : a.status.localeCompare(b.status)));
  return { data: { groups }, error: null };
}

export async function reviewReport(
  report_id: string,
  status: 'reviewed' | 'approved' | 'rejected',
  remarks?: string
): Promise<AppResult<null>> {
  if (!report_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Report ID is required.' } };
  if (!['reviewed', 'approved', 'rejected'].includes(status))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Invalid review status.' } };

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || !profile || profile.role !== 'Coordinator' || profile.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  const { data: target, error: targetError } = await supabase.from('reports')
    .select('student_id, report_type').eq('report_id', report_id).maybeSingle();
  if (targetError) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load report.' } };
  if (!target) return { data: null, error: { code: 'NOT_FOUND', message: 'Report not found or access denied.' } };
  if (!isCoordinatorReviewType(target.report_type))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Routine accomplishment reports are reviewed by the assigned Supervisor.' } };
  if (!await canManageDepartmentRecord(supabase, user.id, profile.role, 'reports', 'report_id', report_id))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Report is outside your department.' } };

  const { data: updated, error } = await supabase.from('reports').update({
    status,
    remarks: remarks?.trim() ?? null,
    updated_at: new Date().toISOString(),
  }).eq('report_id', report_id).in('status', ['submitted', 'rejected']).select('report_id').maybeSingle();

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to review report.' } };
  if (!updated) return { data: null, error: { code: 'NOT_FOUND', message: 'Report not found or access denied.' } };

  await recordAuditEvent({
    actor_user_id: user.id,
    action: `REPORT_${status.toUpperCase()}`,
    entity_type: 'report',
    entity_id: report_id,
    details: { status, remarks },
  });

  return { data: null, error: null };
}

/** A Coordinator decides a journal or requirement stuck for 7 days; decision and audit row are atomic. */
export async function coordinatorOverrideStuckDocument(
  report_id: string,
  decision: 'approved' | 'rejected',
  reason: string
): Promise<AppResult<null>> {
  if (!report_id || !['approved', 'rejected'].includes(decision))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Choose a document and a valid decision.' } };
  if (reason?.trim().length < 10 || reason.trim().length > 1000)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Enter a reason between 10 and 1000 characters.' } };

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Coordinator' || profile?.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'OJT Coordinator access required.' } };

  const { error } = await supabase.rpc('coordinator_override_stuck_document', {
    p_report_id: report_id,
    p_decision: decision,
    p_reason: reason.trim(),
  });
  if (error?.code === '23505')
    return { data: null, error: { code: 'DUPLICATE_REQUEST', message: 'This document was already decided or is not stuck. Refresh the page.' } };
  if (error?.code === '55000')
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'This document has not been waiting 7 days yet.' } };
  if (error?.code === '42501')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Document is outside your department grants.' } };
  if (error?.code === 'P0002')
    return { data: null, error: { code: 'NOT_FOUND', message: 'Document not found.' } };
  if (error)
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to apply and audit the override.' } };
  return { data: null, error: null };
}

export async function listReportsForSupervisor(
  page = 1,
  pageSize = 20
): Promise<AppResult<{ reports: ReportWithStudent[]; total: number }>> {
  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Supervisor' || profile?.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const { data: supervisor } = await supabase
    .from('supervisors')
    .select('supervisor_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!supervisor) return { data: null, error: { code: 'NOT_FOUND', message: 'Supervisor profile not found.' } };

  // Get assigned student IDs
  const { data: assignments } = await supabase
    .from('student_assignments')
    .select('student_id')
    .eq('supervisor_id', supervisor.supervisor_id);

  const studentIds = (assignments ?? []).map((a) => a.student_id);
  if (studentIds.length === 0) {
    return { data: { reports: [], total: 0 }, error: null };
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, error, count } = await supabase
    .from('reports')
    .select(`*, students ( user_id, student_number, course, users ( full_name ) )`, { count: 'exact' })
    .in('student_id', studentIds)
    .in('report_type', SUPERVISOR_REVIEW_REPORT_TYPES)
    .order('submission_date', { ascending: false })
    .range(from, to);

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load trainee reports.' } };

  return { data: { reports: (data ?? []) as ReportWithStudent[], total: count ?? 0 }, error: null };
}

export async function endorseReportBySupervisor(
  report_id: string,
  decision: 'approved' | 'returned',
  supervisor_feedback: string
): Promise<AppResult<null>> {
  if (!report_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Report ID is required.' } };
  if (!['approved', 'returned'].includes(decision)) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Choose approve or return.' } };
  if (!supervisor_feedback?.trim()) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Feedback remarks are required.' } };

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Supervisor' || profile?.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const { data: report, error: lookupError } = await supabase.from('reports')
    .select('student_id, report_type').eq('report_id', report_id).maybeSingle();
  if (lookupError) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load report.' } };
  if (!report) return { data: null, error: { code: 'NOT_FOUND', message: 'Report not found or access denied.' } };
  if (!SUPERVISOR_REVIEW_REPORT_TYPES.some(type => type.toLowerCase() === report.report_type.trim().toLowerCase()))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Supervisors can decide weekly journals only.' } };

  const decidedAt = new Date().toISOString();
  const { data: updated, error } = await supabase.from('reports').update({
      supervisor_feedback: supervisor_feedback.trim(),
      supervisor_endorsed_at: decidedAt,
      supervisor_decision: decision,
      supervisor_decided_by: user.id,
      supervisor_decided_at: decidedAt,
      updated_at: decidedAt,
    })
    .eq('report_id', report_id).is('supervisor_decision', null).select('report_id').maybeSingle();

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to record supervisor feedback.' } };
  if (!updated) return { data: null, error: { code: 'NOT_FOUND', message: 'Report not found or access denied.' } };

  await recordAuditEvent({
    actor_user_id: user.id,
    action: `REPORT_SUPERVISOR_${decision.toUpperCase()}`,
    entity_type: 'report',
    entity_id: report_id,
    details: { decision, supervisor_feedback },
  });

  return { data: null, error: null };
}

// ─── Pre-Deployment Gateway Compliance Tracker ────────────────────────────────

export interface StudentGatewayStatus {
  student_id: string;
  user_id: string;
  student_number: string;
  full_name: string;
  email: string;
  course: string;
  year_level: number;
  submitted_count: number;
  approved_count: number;
  total_required: number;
  missing_documents: string[];
  pending_documents: string[];
  approved_documents: string[];
  compliance_state: 'not_started' | 'in_progress' | 'ready_for_review' | 'ready_for_placement' | 'deployed';
  assigned_company: string | null;
  /** The four ordered requirement steps (ADR 0012), with the file behind each one. */
  requirement_steps: Array<{
    id: string; name: string; state: RequirementState; remarks: string | null;
    report_id: string | null; file_path: string | null; submission_date: string | null;
  }>;
  /** Old combined-file or legacy-only documents still waiting for a decision. */
  extra_reviews: Array<{ report_id: string; name: string; file_path: string; submission_date: string; remarks: string | null }>;
  /** Steps and old documents waiting for the Coordinator. */
  awaiting_review: number;
  /** When a Coordinator last sent this student a requirements reminder (ISO), else null. */
  last_reminded_at: string | null;
  /** Cleared by the four documents, an approved combined file, the legacy four, or already placed. Computed, never stored. */
  is_cleared: boolean;
  /** The company the student is placed at, else the one they entered with the Placement Form. */
  target_company: string | null;
  /** What the student entered on the Placement Form (company, address, supervisor and contact), shown while reviewing it. */
  placement: PlacementDetails | null;
  /** The student's single combined requirements file, if they submitted one. */
  bundle: { report_id: string; status: 'submitted' | 'approved' | 'rejected'; file_path: string; submission_date: string; remarks: string | null } | null;
  documents: {
    spec_id: string;
    spec_name: string;
    status: 'missing' | 'submitted' | 'approved' | 'rejected';
    report_id?: string;
    file_path?: string;
    submission_date?: string;
    remarks?: string | null;
  }[];
}

export interface GatewayComplianceSummary {
  students: StudentGatewayStatus[];
  total_students: number;
  needs_requirements: number;
  /** Students with at least one document waiting for the Coordinator. */
  needs_review: number;
  ready_for_review: number;
  ready_for_placement: number;
  deployed: number;
}


export async function checkStudentGatewayStatus(student_id: string): Promise<{ isCleared: boolean; approvedCount: number; missing: string[] }> {
  const supabase = await createClient();
  const { data: reports } = await supabase
    .from('reports')
    .select('report_type, status')
    .eq('student_id', student_id)
    .eq('status', 'approved');

  return getGatewayStatus(reports || []);
}

export async function getGatewayComplianceSummary(): Promise<AppResult<GatewayComplianceSummary>> {
  const { supabase, profile } = await getTrustedActor();
  if (!profile || profile.role !== 'Coordinator' || profile.account_status !== 'active')
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  // 1. Fetch active students
  const { data: studentsData, error: stuErr } = await supabase
    .from('students')
    .select(`
      student_id,
      student_number,
      course,
      year_level,
      status,
      users!inner (
        user_id,
        full_name,
        email,
        account_status
      )
    `)
    .eq('users.account_status', 'active');

  if (stuErr) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load students.' } };

  // 2. Fetch active assignments
  const { data: assignmentsData } = await supabase
    .from('student_assignments')
    .select('student_id, assignment_status, companies ( company_name )')
    .eq('assignment_status', 'active');

  const assignmentMap = new Map<string, string>();
  (assignmentsData ?? []).forEach((a: any) => {
    const comp = Array.isArray(a.companies) ? a.companies[0] : a.companies;
    assignmentMap.set(a.student_id, comp?.company_name || 'Assigned Workplace');
  });

  // 3. Fetch all reports
  const { data: reportsData } = await supabase
    .from('reports')
    .select('report_id, student_id, report_type, status, file_path, submission_date, remarks, details')
    .order('submission_date', { ascending: false });

  const studentReportsMap = new Map<string, any[]>();
  (reportsData ?? []).forEach((r) => {
    const arr = studentReportsMap.get(r.student_id) || [];
    arr.push(r);
    studentReportsMap.set(r.student_id, arr);
  });

  // Last requirements reminder per student, read from the notifications that sendRequirementReminder writes.
  const lastReminded = new Map<string, string>();
  const userIds = (studentsData ?? []).map((s: any) => (Array.isArray(s.users) ? s.users[0] : s.users)?.user_id).filter(Boolean);
  if (userIds.length) {
    const { data: reminders } = await getServiceClient().from('notifications')
      .select('receiver_user_id, notification_date')
      .in('receiver_user_id', userIds).like('message', `${REMINDER_PREFIX}%`)
      .order('notification_date', { ascending: false });
    // Newest first, so the first row seen per student is the latest.
    (reminders ?? []).forEach(r => { if (!lastReminded.has(r.receiver_user_id)) lastReminded.set(r.receiver_user_id, r.notification_date); });
  }

  // 4. Build gateway compliance array
  const students: StudentGatewayStatus[] = (studentsData ?? []).map((s: any) => {
    const user = Array.isArray(s.users) ? s.users[0] : s.users;
    const userReports = studentReportsMap.get(s.student_id) || [];
    const assignedCompany = assignmentMap.get(s.student_id) || null;

    let submittedCount = 0;
    let approvedCount = 0;
    const missingDocs: string[] = [];
    const pendingDocs: string[] = [];
    const approvedDocs: string[] = [];

    // A combined file stands in for all four documents: prefer an approved one, else the latest.
    const bundleRows = userReports.filter(r => isBundleType(r.report_type));
    const bundle = bundleRows.find(r => r.status === 'approved') ?? bundleRows[0];

    const documents = GATEWAY_DOCUMENT_SPECS.map(spec => {
      const match = bundle ?? userReports.find(r => matchesDoc(r.report_type, spec.name));
      if (!match) {
        missingDocs.push(spec.name);
        return {
          spec_id: spec.id,
          spec_name: spec.name,
          status: 'missing' as const,
        };
      }

      submittedCount++;
      if (match.status === 'approved') {
        approvedCount++;
        approvedDocs.push(spec.name);
      } else if (match.status === 'rejected') {
        missingDocs.push(spec.name);
      } else {
        pendingDocs.push(spec.name);
      }

      return {
        spec_id: spec.id,
        spec_name: spec.name,
        status: (match.status as 'submitted' | 'approved' | 'rejected') || 'submitted',
        report_id: match.report_id,
        file_path: match.file_path,
        submission_date: match.submission_date,
        remarks: match.remarks,
      };
    });

    // ADR 0012: ordered steps, the old documents still waiting, and a clearance that is computed from the reports.
    const steps = getRequirementSteps(userReports);
    const requirement_steps = steps.map(step => {
      const row = userReports.find(r => r.report_id === step.report_id);
      return { id: step.id, name: step.name, state: step.state, remarks: step.remarks, report_id: step.report_id, file_path: row?.file_path ?? null, submission_date: row?.submission_date ?? null };
    });
    const extra_reviews = userReports
      .filter(r => r.status === 'submitted' && (isBundleType(r.report_type)
        || (LEGACY_GATEWAY_DOCUMENT_SPECS.some(spec => matchesDoc(r.report_type, spec.name)) && !GATEWAY_DOCUMENT_SPECS.some(spec => matchesDoc(r.report_type, spec.name)))))
      .map(r => ({ report_id: r.report_id, name: describeReportType(r.report_type).label, file_path: r.file_path, submission_date: r.submission_date, remarks: r.remarks ?? null }));
    const awaiting_review = steps.filter(step => step.state === 'for_review').length + extra_reviews.length;
    const is_cleared = Boolean(assignedCompany) || getGatewayStatus(userReports.filter(r => r.status === 'approved')).isCleared;
    const placementRow = userReports.find(r => matchesDoc(r.report_type, GATEWAY_DOCUMENT_SPECS[1].name) && r.details?.company_name);

    let complianceState: StudentGatewayStatus['compliance_state'] = 'not_started';
    if (assignedCompany) {
      complianceState = 'deployed';
    } else if (approvedCount === GATEWAY_DOCUMENT_SPECS.length || getGatewayStatus(userReports.filter(r => r.status === 'approved')).isCleared) {
      // The second test covers students cleared by the legacy four documents (ADR 0012).
      complianceState = 'ready_for_placement';
    } else if (submittedCount === GATEWAY_DOCUMENT_SPECS.length) {
      complianceState = 'ready_for_review';
    } else if (submittedCount > 0) {
      complianceState = 'in_progress';
    }

    return {
      student_id: s.student_id,
      user_id: user?.user_id || '',
      student_number: s.student_number,
      full_name: user?.full_name || 'Unnamed Trainee',
      email: user?.email || '',
      course: s.course,
      year_level: s.year_level,
      submitted_count: submittedCount,
      approved_count: approvedCount,
      total_required: GATEWAY_DOCUMENT_SPECS.length,
      missing_documents: missingDocs,
      pending_documents: pendingDocs,
      approved_documents: approvedDocs,
      compliance_state: complianceState,
      assigned_company: assignedCompany,
      requirement_steps, extra_reviews, awaiting_review, is_cleared,
      last_reminded_at: lastReminded.get(user?.user_id) ?? null,
      target_company: assignedCompany ?? placementRow?.details?.company_name ?? null,
      placement: (placementRow?.details as PlacementDetails | undefined) ?? null,
      documents,
      bundle: bundle ? {
        report_id: bundle.report_id,
        status: bundle.status as 'submitted' | 'approved' | 'rejected',
        file_path: bundle.file_path,
        submission_date: bundle.submission_date,
        remarks: bundle.remarks,
      } : null,
    };
  });

  return {
    data: {
      students,
      total_students: students.length,
      needs_requirements: students.filter(s => s.compliance_state === 'not_started' || s.compliance_state === 'in_progress').length,
      needs_review: students.filter(s => s.awaiting_review > 0).length,
      ready_for_review: students.filter(s => s.compliance_state === 'ready_for_review').length,
      ready_for_placement: students.filter(s => s.compliance_state === 'ready_for_placement').length,
      deployed: students.filter(s => s.compliance_state === 'deployed').length,
    },
    error: null,
  };
}

const REMINDER_PREFIX = 'Coordinator Notice: Please finish your pre-deployment requirements';

export async function sendRequirementReminder(studentUserId: string, missingDocs: string[]): Promise<AppResult<null>> {
  const { supabase, user, profile } = await getTrustedActor();
  if (!user || !profile || profile.role !== 'Coordinator' || profile.account_status !== 'active') {
    return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  }
  if (!await canManageDepartmentStudent(supabase, user.id, profile.role, studentUserId, 'user_id'))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Student is outside your department.' } };

  const service = getServiceClient();
  const docsText = missingDocs.join(', ');
  const message = `${REMINDER_PREFIX} (${docsText}) in your mobile app, under Reports > Requirements, to unlock company assignment and daily attendance.`;

  const { error } = await service.from('notifications').insert({
    receiver_user_id: studentUserId,
    message,
    status: 'unread',
    notification_date: new Date().toISOString(),
  });

  if (error) {
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to dispatch in-app reminder.' } };
  }

  return { data: null, error: null };
}
