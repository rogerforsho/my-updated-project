import { mobileBffFailure, mobileBffOk, mobileBffPreamble, rejectIfOjtCompleted } from '@/src/lib/mobile-bff';
import { getServiceClient } from '@/src/lib/supabase/service';
import { recordAuditEvent } from '@/src/lib/audit';
import { buildResumePdf } from '@/src/lib/requirementPdfs';
import { loadRequirementContext, signRequirementDownload, storeGeneratedPdf } from '@/src/lib/requirements-server';
import { canSubmitRequirement, checkResumeInput, RESUME_TYPE } from '@ojt/shared';

export const runtime = 'nodejs';

/** Step 1 (ADR 0012): save the resume details, build the one-page PDF and submit it for review. */
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, {
    beforeLimit: rejectIfOjtCompleted,
    limit: { action: 'report_submit', max: 10, windowSeconds: 3600 },
    body: { maxBytes: 8 * 1024, label: 'Resume request' },
  });
  if (pre.response) return pre.response;
  const { actor, body } = pre;

  const checked = checkResumeInput(body);
  if (checked.error !== null) return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: checked.error });
  const resume = checked.value;

  const ctx = await loadRequirementContext(actor.studentId);
  if (!ctx) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not load your record.' });
  if (!canSubmitRequirement(ctx.steps, 'resume'))
    return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Your resume is already waiting for review or approved.' });

  let bytes: Uint8Array;
  try {
    bytes = await buildResumePdf(ctx.facts, resume);
  } catch (error) {
    if (error instanceof Error && error.message === 'PDF_TOO_LONG')
      return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Your resume does not fit on one page. Shorten your skills or certifications.' });
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not build your resume.' });
  }

  const db = getServiceClient();
  const { error: detailsError } = await db.from('student_resume_details').upsert({
    student_id: actor.studentId, mobile_number: resume.mobile_number, address: resume.address,
    education: resume.education, skills: resume.skills, certifications: resume.certifications, updated_at: new Date().toISOString(),
  });
  if (detailsError) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not save your resume details.' });

  const path = await storeGeneratedPdf(actor.user.id, bytes);
  if (!path) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not store your resume.' });
  const { data: report, error } = await db.from('reports')
    .insert({ student_id: actor.studentId, report_type: RESUME_TYPE, file_path: path, status: 'submitted' })
    .select('report_id').single();
  if (error || !report) {
    await db.storage.from('private-documents').remove([path]);
    // The one-pending-per-requirement index refused a double tap.
    if (error?.code === '23505')
      return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Your resume is already waiting for review.' });
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Failed to submit your resume.' });
  }

  await recordAuditEvent({ actor_user_id: actor.user.id, action: 'REPORT_SUBMITTED', entity_type: 'report', entity_id: report.report_id, details: { report_type: RESUME_TYPE, client: 'mobile' } });
  return mobileBffOk({ report_id: report.report_id, signedUrl: await signRequirementDownload(path, ctx.facts, 'resume') });
}
