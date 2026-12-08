'use server';

import { getCoordinator } from '@/src/lib/actor';
import { getServiceClient } from '@/src/lib/supabase/service';
import { getDepartmentByCourse } from '@/src/lib/departments';
import { defaultStudentPassword } from '@/src/lib/default-password';
import { provisionAccount, rollbackIdentities, supabaseAuthAdapter } from '@/src/lib/account-provisioning';
import { parseCsv } from '@/src/lib/csv';
import { recordAuditEvent } from '@/src/lib/audit';
import { authActionLimit } from '@/src/services/auth/internal';
import { isStudentRegistrationCourse, programForCourse } from '@ojt/shared';
import type { AppResult } from '@ojt/shared';

const MAX_ROWS = 500;
const MAX_CSV_CHARS = 1_000_000;
const EXPECTED_HEADER = ['full_name', 'email', 'student_number', 'course'];
// Optional trailing columns (ADR 0013): a file may stop after any of them.
const OPTIONAL_HEADER = ['section', 'advisor_email'];

export interface ImportPreviewRow {
  line: number;
  full_name: string;
  email: string;
  student_number: string;
  course: string;
  section: string;
  advisor_email: string;
  advisor_user_id: string | null;
  errors: string[];
}

export interface ImportPreview {
  rows: ImportPreviewRow[];
  errorCount: number;
}

async function assertCoordinator() {
  const { user, scope, authorized } = await getCoordinator();
  return authorized && user ? { user, departments: scope.departments, programs: scope.programs ?? null } : null;
}

const forbidden = { code: 'FORBIDDEN' as const, message: 'Access denied.' };

async function buildPreview(csvText: string, departments: string[], programs: string[] | null): Promise<AppResult<ImportPreview>> {
  if (typeof csvText !== 'string' || !csvText.trim())
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'The file is empty.' } };
  if (csvText.length > MAX_CSV_CHARS)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'The file is too large (1 MB maximum).' } };

  const [header, ...body] = parseCsv(csvText);
  const columns = header?.map(cell => cell.trim().toLowerCase()) ?? [];
  const validHeader = columns.length >= EXPECTED_HEADER.length && columns.length <= EXPECTED_HEADER.length + OPTIONAL_HEADER.length
    && columns.join(',') === [...EXPECTED_HEADER, ...OPTIONAL_HEADER].slice(0, columns.length).join(',');
  if (!header || !validHeader)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: `The first row must be: ${EXPECTED_HEADER.join(',')} (optional: ${OPTIONAL_HEADER.join(',')})` } };
  if (!body.length) return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'The file has no student rows.' } };
  if (body.length > MAX_ROWS)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: `Import at most ${MAX_ROWS} students at a time.` } };

  const rows: ImportPreviewRow[] = body.map((cells, index) => {
    const [full_name = '', email = '', student_number = '', course = '', section = '', advisor_email = ''] = cells.map(cell => cell.trim());
    const errors: string[] = [];
    if (section.length > 40) errors.push('Section is 40 characters at most.');
    if (advisor_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(advisor_email)) errors.push('Advisor email is not valid.');
    if (!full_name || full_name.length > 150) errors.push('Full name is required (150 characters maximum).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.push('Email is not valid.');
    if (!student_number || student_number.length > 50) errors.push('Student number is required (50 characters maximum).');
    const normalizedCourse = course.toUpperCase();
    if (!isStudentRegistrationCourse(normalizedCourse)) errors.push('Course must be BSIT, BS-CPE, BSBA-HRM or BSENTREP.');
    else {
      const department = getDepartmentByCourse(normalizedCourse);
      if (!department) errors.push('Course has no department. Use BSIT, BS-CPE, BSBA-HRM or BSENTREP.');
      else if (!departments.includes(department)) errors.push('Course is outside your department.');
      else if (programs && !programs.includes(programForCourse(normalizedCourse) ?? '')) errors.push('Course is outside your programs.');
    }
    return { line: index + 2, full_name, email: email.toLowerCase(), student_number, course: normalizedCourse, section, advisor_email: advisor_email.toLowerCase(), advisor_user_id: null, errors };
  });

  const seenEmails = new Set<string>();
  const seenNumbers = new Set<string>();
  for (const row of rows) {
    if (seenEmails.has(row.email)) row.errors.push('Email appears more than once in the file.');
    if (seenNumbers.has(row.student_number.toLowerCase())) row.errors.push('Student number appears more than once in the file.');
    seenEmails.add(row.email);
    seenNumbers.add(row.student_number.toLowerCase());
  }

  const service = getServiceClient();
  const [{ data: usedEmails, error: emailError }, { data: usedNumbers, error: numberError }] = await Promise.all([
    service.from('users').select('email').in('email', rows.map(row => row.email)),
    service.from('students').select('student_number').in('student_number', rows.map(row => row.student_number)),
  ]);
  if (emailError || numberError)
    return { data: null, error: { code: 'SERVER_FAILURE', message: 'Could not check the file against existing accounts.' } };
  const takenEmails = new Set((usedEmails ?? []).map(row => String(row.email).toLowerCase()));
  const takenNumbers = new Set((usedNumbers ?? []).map(row => String(row.student_number).toLowerCase()));
  for (const row of rows) {
    if (takenEmails.has(row.email)) row.errors.push('An account with this email already exists.');
    if (takenNumbers.has(row.student_number.toLowerCase())) row.errors.push('This student number already has an account.');
  }

  // An advisor must exist, be active, and belong to the student's department; a typo must not drop the assignment silently.
  const wantedAdvisors = [...new Set(rows.map(row => row.advisor_email).filter(Boolean))];
  if (wantedAdvisors.length) {
    const { data: advisorUsers, error: advisorError } = await service.from('users').select('user_id, email')
      .eq('role', 'Advisor').eq('account_status', 'active').in('email', wantedAdvisors);
    const ids = (advisorUsers ?? []).map(user => user.user_id as string);
    const { data: advisorRows, error: departmentError } = ids.length
      ? await service.from('advisors').select('user_id, department').in('user_id', ids)
      : { data: [] as { user_id: string; department: string }[], error: null };
    if (advisorError || departmentError)
      return { data: null, error: { code: 'SERVER_FAILURE', message: 'Could not check the advisors in the file.' } };
    const advisorByEmail = new Map((advisorUsers ?? []).map(user => [String(user.email).toLowerCase(), user.user_id as string]));
    const departmentById = new Map((advisorRows ?? []).map(advisor => [advisor.user_id, advisor.department]));
    for (const row of rows) {
      if (!row.advisor_email) continue;
      const advisorId = advisorByEmail.get(row.advisor_email);
      if (!advisorId) row.errors.push('No active advisor has this email.');
      else if (departmentById.get(advisorId) !== getDepartmentByCourse(row.course)) row.errors.push('Advisor is in a different department from this student.');
      else row.advisor_user_id = advisorId;
    }
  }

  return { data: { rows, errorCount: rows.filter(row => row.errors.length).length }, error: null };
}

export async function previewStudentImport(csvText: string): Promise<AppResult<ImportPreview>> {
  const actor = await assertCoordinator();
  if (!actor) return { data: null, error: forbidden };
  return buildPreview(csvText, actor.departments, actor.programs);
}

export async function commitStudentImport(csvText: string): Promise<AppResult<{ imported: number }>> {
  const actor = await assertCoordinator();
  if (!actor) return { data: null, error: forbidden };
  const limited = await authActionLimit('student_import', actor.user.id, 10, 3600, 'user');
  if (limited) return { data: null, error: limited };

  const built = await buildPreview(csvText, actor.departments, actor.programs);
  if (built.error || !built.data) return { data: null, error: built.error ?? { code: 'SERVER_FAILURE', message: 'Could not read the file.' } };
  const preview = built.data;
  if (preview.errorCount)
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Fix the rows with errors before importing. Nothing was imported.' } };

  const service = getServiceClient();
  const adapter = supabaseAuthAdapter(service);
  const createdIds: string[] = [];
  let failure: string | null = null;
  let leftovers = 0;
  for (const row of preview.rows) {
    // The student_import invite tells the student trigger to skip only the ID-card check.
    const result = await provisionAccount(adapter, {
      email: row.email, role: 'Student', full_name: row.full_name, inviteKind: 'student_import',
      password: defaultStudentPassword(row.student_number),
      user_metadata: { student_number: row.student_number, course: row.course, year_level: 4 },
      setup: async userId => {
        const { error } = await service.from('users')
          .update({ account_status: 'active', must_change_password: true, full_name: row.full_name })
          .eq('user_id', userId);
        if (error || (!row.section && !row.advisor_user_id)) return error;
        // A failure here rolls the whole account back, so the section and advisor are never half-applied.
        const { data: student, error: studentError } = await service.from('students')
          .update({ section: row.section || null }).eq('user_id', userId).select('student_id').maybeSingle();
        if (studentError || !student) return studentError ?? { message: 'Student row not found.' };
        if (!row.advisor_user_id) return null;
        return (await service.from('advisor_students')
          .insert({ student_id: student.student_id, advisor_user_id: row.advisor_user_id, assigned_by: actor.user.id })).error;
      },
    });
    if (result.ok) { createdIds.push(result.userId); continue; }
    if (result.kind === 'cleanup_needed') leftovers++; // this row's own rollback failed
    failure = result.kind === 'invite_unavailable' ? `Line ${row.line}: import is not available right now.`
      : result.kind === 'setup_failed' || result.kind === 'cleanup_needed' ? `Line ${row.line}: the account could not be activated.`
      : `Line ${row.line}: the account could not be created.`;
    break;
  }

  if (failure) {
    // Auth users cannot join a database transaction, so undo the run by deleting every account it created.
    const undoFailed = await rollbackIdentities(adapter, createdIds);
    leftovers += undoFailed;
    await recordAuditEvent({
      actor_user_id: actor.user.id,
      action: 'STUDENT_IMPORT_FAILED',
      entity_type: 'user',
      details: { rows: preview.rows.length, rolled_back: createdIds.length - undoFailed, needs_cleanup: leftovers },
    });
    return { data: null, error: { code: 'SERVER_FAILURE', message: leftovers
      ? `${failure} Nothing was kept except ${leftovers} account(s) that need administrator cleanup.`
      : `${failure} Nothing was imported.` } };
  }

  await recordAuditEvent({
    actor_user_id: actor.user.id,
    action: 'STUDENT_IMPORTED',
    entity_type: 'user',
    details: { count: createdIds.length },
  });
  return { data: { imported: createdIds.length }, error: null };
}
