'use server';

import { getCoordinator } from '@/src/lib/actor';
import { canManageDepartmentStudent, canManageDepartmentRecord } from '@/src/lib/department-scope';
import { recordAuditEvent } from '@/src/lib/audit';
import { getServiceClient } from '@/src/lib/supabase/service';
import { enforcePlacementBasis, loadApprovedPlacementForm } from '@/src/lib/placement-basis';
import { checkStudentGatewayStatus } from './reports';
import { checkClearanceStatus } from './certificates';

// 'use server' files may only export async functions, so the page matches this prefix to offer the override prompt.
const COMPLETION_BLOCKED = 'Completion requirements not met';
import { GATEWAY_DOCUMENT_SPECS, getGatewayStatus, matchCompanies, matchSupervisors, normalizeCompanyName, placementDifferences, practicumWindowError } from '@ojt/shared';
import type { PlacementDetails } from '@ojt/shared';
import type { AppResult, DbStudentAssignment, AssignmentStatus, StudentStatus } from '@ojt/shared';

export interface AssignmentInput {
  student_id: string;
  company_id: string;
  branch_id: string;
  supervisor_id: string;
  start_date: string;
  end_date?: string;
  /** Required when the company or Supervisor differs from the student's approved Placement Form. */
  deviation_reason?: string;
}

export interface AssignmentDetail extends DbStudentAssignment {
  students: { user_id?: string; student_number: string; course: string; year_level: number; status: StudentStatus; users: { full_name: string; email: string } };
  companies: { company_name: string };
  company_branches?: { branch_name: string; address: string };
  supervisors: { position: string; users: { full_name: string; email: string } };
}

function applyAssignmentSearch(query: any, q?: string) {
  // one table per query: a student number has digits, otherwise match the name
  if (!q) return query;
  return /\d/.test(q)
    ? query.ilike('students.student_number', `%${q}%`)
    : query.ilike('students.users.full_name', `%${q}%`);
}

// One row per company with its true assignment count and how many are still active, so folded groups need no row load.
// shortcut: counts in JS from a narrow select, fine for a department-sized list; move to a SQL group-by past ~1000 assignments.
export async function listAssignmentGroups(
  search?: string
): Promise<AppResult<{ groups: Array<{ company_id: string; company_name: string; count: number; active: number }> }>> {
  const { supabase, authorized } = await getCoordinator();
  if (!authorized) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const q = search?.trim().replace(/[%_,()]/g, '');
  const { data, error } = await applyAssignmentSearch(
    supabase
      .from('student_assignments')
      .select(`company_id, assignment_status, companies ( company_name ), students${q ? '!inner' : ''} ( student_number, users${q ? '!inner' : ''} ( full_name ) )`),
    q
  ).limit(5000);
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load assignment groups.' } };

  const byCompany = new Map<string, { company_id: string; company_name: string; count: number; active: number }>();
  for (const row of (data ?? []) as any[]) {
    const g = byCompany.get(row.company_id) ?? { company_id: row.company_id, company_name: row.companies?.company_name ?? 'Unknown company', count: 0, active: 0 };
    g.count += 1;
    if (row.assignment_status === 'active') g.active += 1;
    byCompany.set(row.company_id, g);
  }
  return { data: { groups: [...byCompany.values()].sort((a, b) => a.company_name.localeCompare(b.company_name)) }, error: null };
}

export async function listAssignments(
  page = 1,
  pageSize = 20,
  search?: string,
  companyId?: string
): Promise<AppResult<{ assignments: AssignmentDetail[]; total: number }>> {
  const { supabase, authorized } = await getCoordinator();
  if (!authorized) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const q = search?.trim().replace(/[%_,()]/g, '');
  let query = supabase
    .from('student_assignments')
    .select(`
      *,
      students${q ? '!inner' : ''} (
        user_id, student_number, course, year_level, status,
        users${q ? '!inner' : ''} ( full_name, email )
      ),
      companies ( company_name ),
      company_branches ( branch_name, address ),
      supervisors (
        position,
        users ( full_name, email )
      )
    `, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  query = applyAssignmentSearch(query, q);
  if (companyId) query = query.eq('company_id', companyId);

  const { data, error, count } = await query;
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load assignments.' } };
  return { data: { assignments: data as AssignmentDetail[], total: count ?? 0 }, error: null };
}

export async function createAssignment(input: AssignmentInput): Promise<AppResult<DbStudentAssignment>> {
  if (!input.student_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Student is required.' } };
  if (!input.company_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Company is required.' } };
  if (!input.supervisor_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Supervisor is required.' } };
  if (!input.start_date) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Start date is required.' } };
  const windowError = practicumWindowError(input.start_date, input.end_date);
  if (windowError) return { data: null, error: { code: 'VALIDATION_FAILURE', message: windowError } };

  const { supabase, user, role, authorized, scope } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentStudent(supabase, user.id, role, input.student_id, 'student_id', scope))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Student is outside your department.' } };
  if (!input.branch_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'HTE branch is required.' } };

  // Check for existing active assignment for this student
  const { data: existing } = await supabase
    .from('student_assignments')
    .select('assignment_id')
    .eq('student_id', input.student_id)
    .eq('assignment_status', 'active')
    .maybeSingle();

  if (existing) return { data: null, error: { code: 'DUPLICATE_REQUEST', message: 'Student already has an active assignment.' } };

  // Enforce Pre-Deployment Gateway Requirement: Student must have mandatory gateway documents approved
  const gateway = await checkStudentGatewayStatus(input.student_id);
  if (!gateway.isCleared) {
    return {
      data: null,
      error: {
        code: 'VALIDATION_FAILURE',
        message: `Cannot assign trainee: Student has only ${gateway.approvedCount}/${GATEWAY_DOCUMENT_SPECS.length} approved pre-deployment requirements. Missing or unapproved: ${gateway.missing.join(', ')}.`,
      },
    };
  }

  // Verify supervisor belongs to the selected company
  const { data: supervisor } = await supabase
    .from('supervisors')
    .select('company_id')
    .eq('supervisor_id', input.supervisor_id)
    .single();

  if (!supervisor) return { data: null, error: { code: 'NOT_FOUND', message: 'Supervisor not found.' } };
  if (supervisor.company_id !== input.company_id)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Supervisor does not belong to the selected company.' } };

  const { data: branch } = await supabase.from('company_branches').select('branch_id')
    .eq('branch_id', input.branch_id).eq('company_id', input.company_id).eq('status', 'active').maybeSingle();
  if (!branch) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Select an active branch of the selected HTE.' } };

  const basis = await enforcePlacementBasis(supabase, user.id, input.student_id, input.company_id, input.supervisor_id, input.deviation_reason);
  if (!basis.ok) return { data: null, error: basis.error };

  const { data, error } = await supabase
    .from('student_assignments')
    .insert({
      student_id: input.student_id,
      company_id: input.company_id,
      branch_id: input.branch_id,
      supervisor_id: input.supervisor_id,
      start_date: input.start_date,
      end_date: input.end_date ?? null,
      assignment_status: 'active',
    })
    .select()
    .single();

  if (error?.message.includes('not accepting new students'))
    return { data: null, error: { code: 'FORBIDDEN', message: 'This company is not accepting new students.' } };
  if (error?.code === '22023') return { data: null, error: { code: 'VALIDATION_FAILURE', message: error.message } };
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to create assignment.' } };

  // Log Audit Trail
  await recordAuditEvent({
    actor_user_id: user.id,
    action: 'STUDENT_ASSIGNED',
    entity_type: 'student_assignment',
    entity_id: data.assignment_id,
    details: { student_id: input.student_id, company_id: input.company_id, supervisor_id: input.supervisor_id },
  });

  return { data: data as DbStudentAssignment, error: null };
}

export async function updateAssignmentStatus(
  assignment_id: string,
  assignment_status: AssignmentStatus,
  override_reason?: string
): Promise<AppResult<null>> {
  if (!assignment_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Assignment ID is required.' } };

  const { supabase, user, role, authorized, scope } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentRecord(supabase, user.id, role, 'student_assignments', 'assignment_id', assignment_id))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Assignment is outside your department.' } };

  // Completing a placement follows the clearance gateway; a coordinator may override it with a recorded reason.
  const missing: string[] = [];
  const reason = override_reason?.trim() ?? '';
  if (assignment_status === 'completed') {
    const { data: row } = await supabase.from('student_assignments').select('student_id').eq('assignment_id', assignment_id).maybeSingle();
    if (!row) return { data: null, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } };
    const clearance = await checkClearanceStatus(row.student_id);
    if (clearance.error || !clearance.data) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Could not check completion requirements.' } };
    const c = clearance.data;
    if (!c.hours_met) missing.push(`Credited Hours ${c.completed_hours}/${c.required_hours}`);
    if (!c.final_report_approved) missing.push('approved final report');
    if (!c.hte_evaluation_submitted) missing.push('HTE evaluation');
    if (!c.evaluation_passed) missing.push('passing final evaluation');
    if (missing.length && reason.length < 10)
      return { data: null, error: { code: 'VALIDATION_FAILURE', message: `${COMPLETION_BLOCKED}: ${missing.join(', ')}. Give an override reason (at least 10 characters) to complete anyway.` } };
  }

  const { error } = await supabase
    .from('student_assignments')
    .update({ assignment_status })
    .eq('assignment_id', assignment_id);

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to update assignment.' } };

  await recordAuditEvent({
    actor_user_id: user.id,
    action: `ASSIGNMENT_${assignment_status.toUpperCase()}`,
    entity_type: 'student_assignment',
    entity_id: assignment_id,
    details: missing.length ? { status: assignment_status, override_reason: reason, unmet: missing } : { status: assignment_status },
  });

  return { data: null, error: null };
}

/** Undo a Complete: the student gets their active placement back. Needs a recorded reason and is refused once a certificate exists. */
export async function reopenAssignment(assignment_id: string, reason: string): Promise<AppResult<null>> {
  if (!assignment_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Assignment ID is required.' } };
  const why = reason?.trim() ?? '';
  if (why.length < 10) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Give a reason of at least 10 characters.' } };

  const { supabase, user, role, authorized } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentRecord(supabase, user.id, role, 'student_assignments', 'assignment_id', assignment_id))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Assignment is outside your department.' } };

  const { data: row } = await supabase.from('student_assignments').select('student_id, assignment_status').eq('assignment_id', assignment_id).maybeSingle();
  if (!row) return { data: null, error: { code: 'NOT_FOUND', message: 'Assignment not found.' } };
  if (row.assignment_status !== 'completed') return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Only a completed placement can be reopened.' } };

  const { data: cert } = await supabase.from('certificates').select('certificate_id').eq('student_id', row.student_id).maybeSingle();
  if (cert) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'A certificate was already issued, so this placement cannot be reopened.' } };

  const { error } = await supabase.from('student_assignments').update({ assignment_status: 'active' }).eq('assignment_id', assignment_id);
  // 23505 is the one-active-placement-per-student unique index.
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: error.code === '23505' ? 'This student already has an active placement.' : 'Failed to reopen the assignment.' } };

  await recordAuditEvent({
    actor_user_id: user.id, action: 'ASSIGNMENT_REOPENED', entity_type: 'student_assignment', entity_id: assignment_id,
    details: { status: 'active', reopened_from: 'completed', reason: why },
  });

  // Tell the student why attendance is open again; a failed notice must not undo the reopen.
  const { data: student } = await supabase.from('students').select('user_id').eq('student_id', row.student_id).maybeSingle();
  if (student?.user_id) {
    await getServiceClient().from('notifications').insert({
      receiver_user_id: student.user_id,
      message: `Your OJT Coordinator reopened your placement, so you can log attendance again. Reason: ${why}`,
      status: 'unread',
      notification_date: new Date().toISOString(),
    });
  }
  return { data: null, error: null };
}

export async function updateStudentStatus(
  student_id: string,
  status: StudentStatus
): Promise<AppResult<null>> {
  if (!student_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Student ID is required.' } };
  // Completion goes through the final-grade workflow, not this control.
  if (!(['dropped', 'inc', 'terminated'] as StudentStatus[]).includes(status))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Status must be DROPPED, INC, or TERMINATED.' } };

  const { supabase, user, role, authorized, scope } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentStudent(supabase, user.id, role, student_id, 'student_id', scope))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Student is outside your department.' } };

  const { data: certificate } = await supabase
    .from('certificates').select('student_id').eq('student_id', student_id).maybeSingle();
  if (certificate)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Completed OJT records are read-only.' } };

  const { error } = await supabase
    .from('students')
    .update({ status })
    .eq('student_id', student_id);

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to update student status.' } };

  await recordAuditEvent({
    actor_user_id: user.id,
    action: `STUDENT_STATUS_${status.toUpperCase()}`,
    entity_type: 'student',
    entity_id: student_id,
    details: { status },
  });

  return { data: null, error: null };
}

export async function reassignStudent(
  student_id: string,
  new_company_id: string,
  new_branch_id: string,
  new_supervisor_id: string,
  start_date: string,
  deviation_reason?: string
): Promise<AppResult<DbStudentAssignment>> {
  const { supabase, user, role, authorized, scope } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentStudent(supabase, user.id, role, student_id, 'student_id', scope))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Student is outside your department.' } };

  // Checked before the old assignment is closed, so a refusal leaves the student placed where they were.
  const basis = await enforcePlacementBasis(supabase, user.id, student_id, new_company_id, new_supervisor_id, deviation_reason);
  if (!basis.ok) return { data: null, error: basis.error };

  // 1. Mark current active assignment as 'reassigned'
  await supabase
    .from('student_assignments')
    .update({
      assignment_status: 'reassigned',
      end_date: new Date().toISOString().split('T')[0],
    })
    .eq('student_id', student_id)
    .eq('assignment_status', 'active');

  // 2. Create new active assignment
  const { data: newAssignment, error } = await supabase
    .from('student_assignments')
    .insert({
      student_id,
      company_id: new_company_id,
      branch_id: new_branch_id,
      supervisor_id: new_supervisor_id,
      start_date,
      assignment_status: 'active',
    })
    .select()
    .single();

  if (error || !newAssignment) {
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to reassign student.' } };
  }

  await recordAuditEvent({
    actor_user_id: user.id,
    action: 'STUDENT_REASSIGNED',
    entity_type: 'student_assignment',
    entity_id: newAssignment.assignment_id,
    details: { student_id, new_company_id, new_supervisor_id },
  });

  return { data: newAssignment as DbStudentAssignment, error: null };
}

export interface StudentAssignmentOption {
  student_id: string;
  user_id: string;
  student_number: string;
  full_name: string;
  course: string;
  status: string;
  is_gateway_cleared: boolean;
  gateway_approved_count: number;
  missing_gateway_documents: string[];
  has_active_assignment: boolean;
}

export async function listStudentsForAssignment(): Promise<AppResult<StudentAssignmentOption[]>> {
  const { supabase, authorized } = await getCoordinator();
  if (!authorized) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  // 1. Fetch active students
  const { data, error } = await supabase
    .from('students')
    .select(`
      student_id, user_id, student_number, course, status,
      users!inner ( full_name, account_status )
    `)
    .eq('users.account_status', 'active');

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load students.' } };

  // 2. Fetch existing active assignments
  const { data: activeAssignments } = await supabase
    .from('student_assignments')
    .select('student_id')
    .eq('assignment_status', 'active');

  const assignedStudentIds = new Set((activeAssignments ?? []).map(a => a.student_id));

  // 3. Fetch all approved reports to check gateway compliance
  const { data: approvedReports } = await supabase
    .from('reports')
    .select('student_id, report_type')
    .eq('status', 'approved');

  const approvedByStudent = new Map<string, Array<{ report_type: string }>>();
  (approvedReports ?? []).forEach(r => {
    approvedByStudent.set(r.student_id, [...(approvedByStudent.get(r.student_id) ?? []), r]);
  });

  interface AssignmentStudentRow {
    student_id: string;
    user_id: string;
    student_number: string;
    course: string;
    status: string;
    users: { full_name: string; account_status: string } | { full_name: string; account_status: string }[];
  }

  const students: StudentAssignmentOption[] = (data ?? []).map((s: AssignmentStudentRow) => {
    const user = Array.isArray(s.users) ? s.users[0] : s.users;
    // Same rule as the server-side placement check (getGatewayStatus), so a legacy-cleared student is not shown as incomplete.
    const gateway = getGatewayStatus(approvedByStudent.get(s.student_id) ?? []);
    const isCleared = gateway.isCleared;
    const missing = gateway.missing;

    return {
      student_id: s.student_id,
      user_id: s.user_id,
      student_number: s.student_number,
      full_name: user?.full_name ?? '',
      course: s.course,
      status: s.status,
      is_gateway_cleared: isCleared,
      gateway_approved_count: gateway.approvedCount,
      missing_gateway_documents: missing,
      has_active_assignment: assignedStudentIds.has(s.student_id),
    };
  });

  return { data: students, error: null };
}

export async function listSupervisorsForCompany(
  company_id: string
): Promise<AppResult<{ supervisor_id: string; full_name: string; position: string }[]>> {
  if (!company_id) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Company ID is required.' } };

  const { supabase, authorized } = await getCoordinator();
  if (!authorized) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };

  const { data, error } = await supabase
    .from('supervisors')
    .select('supervisor_id, position, users ( full_name )')
    .eq('company_id', company_id);

  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load supervisors.' } };

  interface SupervisorRow {
    supervisor_id: string;
    position: string;
    users: { full_name: string } | { full_name: string }[];
  }

  return {
    data: (data ?? []).map((s: SupervisorRow) => {
      const user = Array.isArray(s.users) ? s.users[0] : s.users;
      return {
        supervisor_id: s.supervisor_id,
        full_name: user?.full_name ?? '',
        position: s.position,
      };
    }),
    error: null,
  };
}

export interface PlacementBasisView {
  details: PlacementDetails | null;
  /** Registered companies whose name equals the form's company name. */
  companies: { company_id: string; company_name: string }[];
  /** Supervisors of the chosen company that fit the form (several means the Coordinator chooses). */
  supervisors: { supervisor_id: string; full_name: string; position: string; email: string }[];
  /** Differences between the form and the chosen company and Supervisor; a reason is needed when not empty. */
  differences: string[];
}

/** What the student declared on the approved Placement Form, and how the current choice compares. Read only. */
export async function getPlacementBasis(student_id: string, company_id?: string, supervisor_id?: string): Promise<AppResult<PlacementBasisView>> {
  const { supabase, user, role, authorized, scope } = await getCoordinator();
  if (!authorized || !user) return { data: null, error: { code: 'FORBIDDEN', message: 'Access denied.' } };
  if (!await canManageDepartmentStudent(supabase, user.id, role, student_id, 'student_id', scope))
    return { data: null, error: { code: 'FORBIDDEN', message: 'Student is outside your department.' } };
  const { details, error } = await loadApprovedPlacementForm(supabase, student_id);
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Could not load the Placement Form.' } };
  const view: PlacementBasisView = { details, companies: [], supervisors: [], differences: [] };
  if (!details) return { data: view, error: null };

  const firstWord = normalizeCompanyName(details.company_name).split(' ')[0] ?? '';
  const { data: companies } = firstWord
    ? await supabase.from('companies').select('company_id, company_name').ilike('company_name', `%${firstWord.replace(/[%_,]/g, '')}%`).limit(50)
    : { data: [] };
  const ids = matchCompanies(details, companies ?? []);
  view.companies = (companies ?? []).filter(c => ids.includes(c.company_id));
  if (!company_id) return { data: view, error: null };

  const { data: sups } = await supabase.from('supervisors').select('supervisor_id, position, users ( full_name, email )').eq('company_id', company_id);
  type Row = { supervisor_id: string; position: string; users: { full_name: string; email: string } | { full_name: string; email: string }[] };
  const rows = ((sups ?? []) as Row[]).map(s => {
    const u = Array.isArray(s.users) ? s.users[0] : s.users;
    return { supervisor_id: s.supervisor_id, position: s.position, full_name: u?.full_name ?? '', email: u?.email ?? '' };
  });
  view.supervisors = matchSupervisors(details, rows);
  const { data: company } = await supabase.from('companies').select('company_name').eq('company_id', company_id).maybeSingle();
  const chosen = rows.find(s => s.supervisor_id === supervisor_id);
  if (company && chosen) view.differences = placementDifferences(details, { company_name: company.company_name, supervisor: chosen });
  return { data: view, error: null };
}
