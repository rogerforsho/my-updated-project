'use server';

import { getCoordinator } from '@/src/lib/actor';
import { getServiceClient } from '@/src/lib/supabase/service';
import { accessPrograms, type AppResult } from '@ojt/shared';

export interface AdvisorOption {
  user_id: string;
  full_name: string;
  email: string;
  department: 'ICS' | 'IBE';
  advisee_count: number;
}

export interface AdvisorAssignmentRow {
  student_id: string;
  /** users.user_id for the Profile Photo; the overview view does not carry it, so it is looked up per page. */
  user_id?: string;
  student_number: string;
  full_name: string;
  course: string;
  section: string | null;
  advisor_user_id: string | null;
  advisor_name: string | null;
}

const denied = { code: 'FORBIDDEN' as const, message: 'Access denied.' };
const failed = (message: string) => ({ code: 'SERVER_FAILURE' as const, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Postgres errors raised by the assignment functions are written for the Coordinator to read.
function rpcMessage(error: { message?: string; code?: string }) {
  return error.code === '42501' || error.code === '22023' ? error.message ?? 'Request refused.' : 'Could not save the assignment.';
}

/** Active advisors in the Coordinator's departments, with how many advisees each has. */
export async function listAdvisorOptions(): Promise<AppResult<AdvisorOption[]>> {
  const { authorized, scope } = await getCoordinator();
  if (!authorized) return { data: null, error: denied };
  // The service client is used for names and counts only, after the department filter below.
  const service = getServiceClient();
  const { data: advisors, error } = await service.from('advisors')
    // advisors has two foreign keys to users (user_id, created_by): name the constraint, not the column, or PostgREST rejects the embed as ambiguous (PGRST201).
    .select('user_id, department, users!advisors_user_id_fkey!inner(full_name, email, account_status)')
    .in('department', scope.departments).eq('users.account_status', 'active');
  if (error) return { data: null, error: failed('Advisors could not be loaded.') };
  const ids = (advisors ?? []).map(a => a.user_id as string);
  const counts = new Map<string, number>();
  if (ids.length) {
    const { data: links, error: linkError } = await service.from('advisor_students')
      .select('advisor_user_id').in('advisor_user_id', ids).is('ended_at', null);
    if (linkError) return { data: null, error: failed('Advisors could not be loaded.') };
    for (const l of links ?? []) counts.set(l.advisor_user_id as string, (counts.get(l.advisor_user_id as string) ?? 0) + 1);
  }
  const rows = (advisors ?? []).map((a: any) => ({
    user_id: a.user_id as string, full_name: a.users.full_name as string, email: a.users.email as string,
    department: a.department as 'ICS' | 'IBE', advisee_count: counts.get(a.user_id) ?? 0,
  })).sort((x, y) => x.full_name.localeCompare(y.full_name));
  return { data: rows, error: null };
}

/** Programs the Coordinator is granted (a department-wide grant expands to all its programs). */
export async function listAdvisorPrograms(): Promise<AppResult<string[]>> {
  const { authorized, scope } = await getCoordinator();
  if (!authorized) return { data: null, error: denied };
  return { data: scope.programs ?? accessPrograms(scope.departments), error: null };
}

/** Students in the Coordinator's scope (row-level security) with their current advisor. */
export async function listStudentsForAdvisors(
  page = 1, pageSize = 20, opts: { search?: string; unassignedOnly?: boolean } = {},
): Promise<AppResult<{ items: AdvisorAssignmentRow[]; total: number }>> {
  const { supabase, authorized } = await getCoordinator({ scoped: false });
  if (!authorized) return { data: null, error: denied };
  const from = (Math.max(1, page) - 1) * pageSize;
  let query = supabase.from('advisor_assignment_overview')
    .select('student_id, student_number, full_name, course, section, advisor_user_id', { count: 'exact' })
    .eq('account_status', 'active')
    .order('full_name', { ascending: true }).range(from, from + pageSize - 1);
  const q = (opts.search ?? '').trim().replace(/[%_,()*]/g, '');
  // shortcut: search matches the name, or the student number when the text is digits and dashes only; upgrade to a combined search if staff ask.
  if (q) query = /^[\d-]+$/.test(q) ? query.ilike('student_number', `%${q}%`) : query.ilike('full_name', `%${q}%`);
  if (opts.unassignedOnly) query = query.is('advisor_user_id', null);
  const { data, error, count } = await query;
  if (error) return { data: null, error: failed('Students could not be loaded.') };

  const advisorIds = [...new Set((data ?? []).map(r => r.advisor_user_id).filter(Boolean) as string[])];
  const names = new Map<string, string>();
  if (advisorIds.length) {
    const { data: users } = await getServiceClient().from('users').select('user_id, full_name').in('user_id', advisorIds);
    for (const u of users ?? []) names.set(u.user_id as string, u.full_name as string);
  }
  const userIds = new Map<string, string>();
  const studentIds = (data ?? []).map(r => r.student_id as string);
  if (studentIds.length) {
    // A failed lookup only means initials instead of photos, so the error is not surfaced.
    const { data: owners } = await supabase.from('students').select('student_id, user_id').in('student_id', studentIds);
    for (const o of owners ?? []) userIds.set(o.student_id as string, o.user_id as string);
  }
  const items = (data ?? []).map(r => ({ ...r, user_id: userIds.get(r.student_id as string), advisor_name: r.advisor_user_id ? names.get(r.advisor_user_id) ?? null : null })) as AdvisorAssignmentRow[];
  return { data: { items, total: count ?? 0 }, error: null };
}

export async function assignAdvisor(studentIds: string[], advisorId: string): Promise<AppResult<{ assigned: number }>> {
  const { supabase, authorized } = await getCoordinator({ scoped: false });
  if (!authorized) return { data: null, error: denied };
  if (!Array.isArray(studentIds) || !studentIds.length || studentIds.length > 500 || !studentIds.every(id => UUID.test(id)) || !UUID.test(advisorId))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Choose one advisor and at least one student.' } };
  const { data, error } = await supabase.rpc('assign_advisor', { p_student_ids: studentIds, p_advisor: advisorId });
  if (error) return { data: null, error: { code: 'VALIDATION_FAILURE', message: rpcMessage(error) } };
  return { data: { assigned: Number(data) || 0 }, error: null };
}

export async function assignAdvisorBySection(course: string, section: string, advisorId: string, onlyUnassigned = true): Promise<AppResult<{ assigned: number }>> {
  const { supabase, authorized } = await getCoordinator({ scoped: false });
  if (!authorized) return { data: null, error: denied };
  if (!course?.trim() || !section?.trim() || !UUID.test(advisorId))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Choose a course, a section and an advisor.' } };
  const { data, error } = await supabase.rpc('assign_advisor_by_section',
    { p_course: course.trim(), p_section: section.trim(), p_advisor: advisorId, p_only_unassigned: onlyUnassigned });
  if (error) return { data: null, error: { code: 'VALIDATION_FAILURE', message: rpcMessage(error) } };
  return { data: { assigned: Number(data) || 0 }, error: null };
}

export async function unassignAdvisor(studentId: string): Promise<AppResult<null>> {
  const { supabase, authorized } = await getCoordinator({ scoped: false });
  if (!authorized) return { data: null, error: denied };
  if (!UUID.test(studentId)) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Student not found.' } };
  const { error } = await supabase.rpc('unassign_advisor', { p_student_id: studentId });
  if (error) return { data: null, error: { code: 'VALIDATION_FAILURE', message: rpcMessage(error) } };
  return { data: null, error: null };
}

/** Section is optional free text such as "4A"; an empty value clears it. */
export async function setStudentSection(studentId: string, section: string): Promise<AppResult<null>> {
  const { supabase, authorized } = await getCoordinator({ scoped: false });
  if (!authorized) return { data: null, error: denied };
  const value = (section ?? '').trim();
  if (!UUID.test(studentId) || value.length > 40)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Section can be up to 40 characters.' } };
  // Row-level security limits this update to students in the Coordinator's scope.
  const { data, error } = await supabase.from('students').update({ section: value || null }).eq('student_id', studentId).select('student_id');
  if (error) return { data: null, error: failed('Could not save the section.') };
  if (!data?.length) return { data: null, error: denied };
  return { data: null, error: null };
}
