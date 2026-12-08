import { mobileBffFailure, mobileBffOk, mobileBffPreamble, isUuid } from '@/src/lib/mobile-bff';
import { loadRequirementContext, signRequirementDownload, stepIdForType } from '@/src/lib/requirements-server';

export const runtime = 'nodejs';

/** A 5-minute link to one of the student's own requirement files, named LastName_ICS-OJT-Resume.pdf. */
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, { body: { maxBytes: 1024, label: 'Request' } });
  if (pre.response) return pre.response;
  const { actor, body } = pre;
  if (!isUuid(body.report_id)) return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Invalid document.' });

  // Row Level Security on the student's own session proves the report is theirs.
  const { data: report } = await actor.supabase.from('reports')
    .select('report_type, file_path').eq('report_id', body.report_id).eq('student_id', actor.studentId).maybeSingle();
  const stepId = report ? stepIdForType(report.report_type) : null;
  if (!report || !stepId || !/\.pdf$/i.test(report.file_path))
    return mobileBffFailure({ status: 404, code: 'NOT_FOUND', message: 'Document not found.' });

  const ctx = await loadRequirementContext(actor.studentId);
  const signedUrl = ctx ? await signRequirementDownload(report.file_path, ctx.facts, stepId) : null;
  if (!signedUrl) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not prepare the download.' });
  return mobileBffOk({ signedUrl });
}
