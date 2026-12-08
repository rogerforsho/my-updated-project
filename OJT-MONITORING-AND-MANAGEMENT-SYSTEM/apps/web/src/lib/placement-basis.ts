import type { SupabaseClient } from '@supabase/supabase-js';
import { matchesDoc, PLACEMENT_FORM_TYPE, placementDifferences, type PlacementDetails } from '@ojt/shared';
import { recordAuditEvent } from '@/src/lib/audit';

export const DEVIATION_REASON_MIN = 10;

type Failure = { code: 'VALIDATION_FAILURE' | 'SERVER_FAILURE'; message: string };
export type PlacementBasis = { ok: true; differences: string[]; details: PlacementDetails | null } | { ok: false; error: Failure };

/** The student's latest approved Placement Form details, or null when there is none to use. */
export async function loadApprovedPlacementForm(supabase: SupabaseClient, studentId: string): Promise<{ details: PlacementDetails | null; error: boolean }> {
  const { data: rows, error } = await supabase.from('reports')
    .select('report_type, details, submission_date').eq('student_id', studentId).eq('status', 'approved');
  if (error) return { details: null, error: true };
  const form = (rows ?? []).filter(r => matchesDoc(r.report_type, PLACEMENT_FORM_TYPE) && r.details?.company_name && r.details?.supervisor_name)
    .sort((a, b) => String(b.submission_date).localeCompare(String(a.submission_date)))[0];
  return { details: (form?.details as PlacementDetails | undefined) ?? null, error: false };
}

/**
 * Compares the company and Supervisor being placed with the student's latest approved Placement Form.
 * No usable form (placed or cleared before the form existed) means nothing to compare, so it never blocks.
 * A difference needs a written reason from the Coordinator. Entity ids come from the caller's own checks.
 */
export async function checkPlacementBasis(
  supabase: SupabaseClient, studentId: string, companyId: string, supervisorId: string, reason?: string | null,
): Promise<PlacementBasis> {
  const loaded = await loadApprovedPlacementForm(supabase, studentId);
  if (loaded.error) return { ok: false, error: { code: 'SERVER_FAILURE', message: "Could not check the student's Placement Form." } };
  const details = loaded.details;
  if (!details) return { ok: true, differences: [], details: null };

  const [{ data: company }, { data: supervisor }] = await Promise.all([
    supabase.from('companies').select('company_name').eq('company_id', companyId).maybeSingle(),
    supabase.from('supervisors').select('supervisor_id, users ( full_name, email )').eq('supervisor_id', supervisorId).maybeSingle(),
  ]);
  const user = Array.isArray(supervisor?.users) ? supervisor?.users[0] : supervisor?.users;
  if (!company || !supervisor) return { ok: false, error: { code: 'SERVER_FAILURE', message: 'Could not load the company or Supervisor to compare.' } };
  const differences = placementDifferences(details, {
    company_name: company.company_name,
    supervisor: { supervisor_id: supervisorId, full_name: user?.full_name ?? '', email: user?.email ?? null },
  });
  if (differences.length && (reason ?? '').trim().length < DEVIATION_REASON_MIN)
    return { ok: false, error: { code: 'VALIDATION_FAILURE', message: `This placement differs from the student's approved Placement Form. ${differences.join(' ')} Write a reason of at least ${DEVIATION_REASON_MIN} characters to continue.` } };
  return { ok: true, differences, details };
}

/** Writes the reason down before the placement is made, so a failed placement still leaves the record. */
export async function recordPlacementDeviation(actorId: string, studentId: string, basis: PlacementBasis, reason?: string | null) {
  if (!basis.ok || !basis.differences.length) return;
  await recordAuditEvent({
    actor_user_id: actorId, action: 'PLACEMENT_DEVIATION_REASON', entity_type: 'student', entity_id: studentId,
    details: { differences: basis.differences, reason: (reason ?? '').trim(), form: basis.details },
  });
}

/** The one call for every placement path: refuse an unexplained deviation, else write the reason down. */
export async function enforcePlacementBasis(
  supabase: SupabaseClient, actorId: string, studentId: string, companyId: string, supervisorId: string, reason?: string | null,
): Promise<PlacementBasis> {
  const basis = await checkPlacementBasis(supabase, studentId, companyId, supervisorId, reason);
  await recordPlacementDeviation(actorId, studentId, basis, reason);
  return basis;
}
