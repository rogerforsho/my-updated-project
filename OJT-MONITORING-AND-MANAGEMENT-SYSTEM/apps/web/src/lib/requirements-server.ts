import 'server-only';
import crypto from 'node:crypto';
import { getRequirementSteps, matchesDoc, GATEWAY_DOCUMENT_SPECS, PLACEMENT_FORM_TYPE, requirementFileName, type PlacementDetails } from '@ojt/shared';
import { getServiceClient } from '@/src/lib/supabase/service';
import { toPublicSupabaseUrl } from '@/src/lib/supabase/public-url';
import type { StudentFacts } from '@/src/lib/requirementPdfs';

const BUCKET = 'private-documents';

/** The student, all their reports and the four ordered steps, read with the service role (the caller is already authenticated). */
export async function loadRequirementContext(studentId: string) {
  const db = getServiceClient();
  const { data: row, error } = await db.from('students')
    .select('student_number, course, year_level, required_hours, users!inner(full_name, email)')
    .eq('student_id', studentId).maybeSingle();
  if (error || !row) return null;
  const { data: reports, error: reportsError } = await db.from('reports')
    .select('report_id, report_type, status, submission_date, remarks, details, file_path').eq('student_id', studentId);
  if (reportsError) return null;
  const user = Array.isArray(row.users) ? row.users[0] : row.users;
  const facts: StudentFacts = {
    fullName: user?.full_name ?? '', email: user?.email ?? '', studentNumber: row.student_number,
    course: row.course, yearLevel: row.year_level, requiredHours: row.required_hours,
  };
  const all = reports ?? [];
  // Company details come from the Placement Form: an approved one wins, else the latest.
  const forms = all.filter(r => matchesDoc(r.report_type, PLACEMENT_FORM_TYPE) && r.details)
    .sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved') || String(b.submission_date).localeCompare(String(a.submission_date)));
  return { facts, reports: all, steps: getRequirementSteps(all), placement: (forms[0]?.details ?? null) as PlacementDetails | null };
}

export function stepIdForType(type: string): string | null {
  return GATEWAY_DOCUMENT_SPECS.find(spec => matchesDoc(type, spec.name))?.id ?? null;
}

/** A short download link; the friendly file name is applied here, stored paths stay UUIDs. */
export async function signRequirementDownload(path: string, facts: StudentFacts, stepId: string, suffix = '') {
  const name = requirementFileName(facts.fullName, facts.course, stepId).replace(/\.pdf$/, `${suffix}.pdf`);
  const { data, error } = await getServiceClient().storage.from(BUCKET).createSignedUrl(path, 300, { download: name });
  return error || !data?.signedUrl ? null : toPublicSupabaseUrl(data.signedUrl);
}

/** A short download link for an already stored PDF, saved under the given file name. */
export async function signPdfDownload(path: string, filename: string) {
  const { data, error } = await getServiceClient().storage.from(BUCKET).createSignedUrl(path, 300, { download: filename });
  return error || !data?.signedUrl ? null : toPublicSupabaseUrl(data.signedUrl);
}

export async function storeGeneratedPdf(userId: string, bytes: Uint8Array): Promise<string | null> {
  const path = `${userId}/reports/${crypto.randomUUID()}.pdf`;
  const { error } = await getServiceClient().storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  return error ? null : path;
}

/** Drafts have a fixed path per student and step, so they never pile up. */
export async function storeDraftPdf(userId: string, stepId: string, bytes: Uint8Array): Promise<string | null> {
  const path = `${userId}/drafts/${stepId}.pdf`;
  const { error } = await getServiceClient().storage.from(BUCKET).upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  return error ? null : path;
}
