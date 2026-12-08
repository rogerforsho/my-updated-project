import { supabase } from '../lib/supabase';
import { requireStudent } from '../lib/studentIdentity';
import { uploadReportToStorage } from '../lib/storage';
import { postWebBff } from '../lib/webBff';
import {
  GATEWAY_DOCUMENT_SPECS, PLACEMENT_FORM_TYPE, getGatewayStatus, getRequirementSteps, matchesDoc,
  type AppResult, type PlacementDetails, type RequirementStep, type ResumeInput,
} from '@ojt/shared';

export interface RequirementsState {
  steps: RequirementStep[];
  /** Cleared by the four documents, or by an approved combined file / the four legacy documents. */
  cleared: boolean;
  /** Cleared without finishing the four steps: nothing more to submit. */
  clearedEarlier: boolean;
  resume: Partial<ResumeInput> | null;
  placement: PlacementDetails | null;
}

/** The student's four ordered steps, read with their own session (Row Level Security limits it to their rows). */
export async function loadRequirements(): Promise<AppResult<RequirementsState>> {
  const who = await requireStudent();
  if (!who.data) return { data: null, error: who.error };
  const { data: rows, error } = await supabase.from('reports')
    .select('report_id, report_type, status, submission_date, remarks, details').eq('student_id', who.data.student_id);
  if (error) return { data: null, error: { code: 'SERVER_FAILURE', message: 'Failed to load your requirements.' } };

  const reports = rows ?? [];
  const steps = getRequirementSteps(reports);
  const cleared = getGatewayStatus(reports.filter(r => r.status === 'approved')).isCleared;
  // A failed read only loses the prefill; the server still validates everything.
  const { data: resume } = await supabase.from('student_resume_details').select('*').eq('student_id', who.data.student_id).maybeSingle();
  const forms = reports.filter(r => matchesDoc(r.report_type, PLACEMENT_FORM_TYPE) && r.details)
    .sort((a, b) => String(b.submission_date).localeCompare(String(a.submission_date)));
  return {
    data: { steps, cleared, clearedEarlier: cleared && !steps.every(s => s.state === 'approved'), resume: resume ?? null, placement: (forms[0]?.details ?? null) as PlacementDetails | null },
    error: null,
  };
}

/** Step 1: the server saves the details, builds the PDF and submits it for review. */
export const buildResume = (input: ResumeInput) =>
  postWebBff<{ report_id: string; signedUrl: string | null }>('/api/mobile/requirements/resume', input);

/** Steps 3 and 4: an unsigned pre-filled draft to print, sign and upload. */
export const getRequirementDraftUrl = (stepId: 'endorsement' | 'waiver') =>
  postWebBff<{ signedUrl: string }>('/api/mobile/requirements/draft', { step_id: stepId });

/** A short link to one of the student's own submitted files. */
export const getRequirementFileUrl = (reportId: string) =>
  postWebBff<{ signedUrl: string }>('/api/mobile/requirements/url', { report_id: reportId });

/** Steps 2 to 4: upload the signed PDF, then submit it; the server checks the step order. Placement also sends company details. */
export async function submitRequirementUpload(
  stepId: 'placement' | 'endorsement' | 'waiver',
  file: { uri: string; name: string },
  details?: PlacementDetails,
): Promise<AppResult<null>> {
  if (!file.name.toLowerCase().endsWith('.pdf'))
    return { data: null, error: { code: 'VALIDATION_FAILURE', message: 'Please attach a PDF file.' } };
  const who = await requireStudent();
  if (!who.data) return { data: null, error: who.error };
  const spec = GATEWAY_DOCUMENT_SPECS.find(s => s.id === stepId)!;
  const upload = await uploadReportToStorage(file.uri, file.name, who.data.user_id, 'application/pdf');
  if (upload.error || !upload.data?.path)
    return { data: null, error: { code: 'SERVER_FAILURE', message: upload.error?.message || 'Failed to upload the document.' } };
  return postWebBff<null>('/api/mobile/reports', { report_type: spec.name, file_path: upload.data.path, remarks: null, ...(details ? { details } : {}) });
}
