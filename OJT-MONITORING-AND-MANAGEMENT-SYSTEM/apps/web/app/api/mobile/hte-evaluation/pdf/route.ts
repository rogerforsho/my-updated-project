import { mobileBffFailure, mobileBffOk, mobileBffPreamble } from '@/src/lib/mobile-bff';
import { getServiceClient } from '@/src/lib/supabase/service';
import { HTE_PDF_SELECT, htePdfFor, type HteEvaluationRow } from '@/src/lib/evaluation-pdf-server';
import { signPdfDownload, storeDraftPdf } from '@/src/lib/requirements-server';

export const runtime = 'nodejs';

/** The student's own submitted HTE evaluation as a filled-in PDF. Not blocked after completion: a finished student can still print it. */
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, {
    limit: { action: 'report_upload', max: 20, windowSeconds: 3600 },
    body: { maxBytes: 1024, label: 'Form request' },
  });
  if (pre.response) return pre.response;
  const { actor } = pre;

  const { data, error } = await getServiceClient().from('hte_evaluations').select(HTE_PDF_SELECT).eq('student_id', actor.studentId).maybeSingle();
  if (error) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not load your evaluation.' });
  if (!data) return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Submit your HTE evaluation first.' });

  let built;
  try {
    built = await htePdfFor(data as unknown as HteEvaluationRow);
  } catch {
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not build your form.' });
  }
  // One fixed path per student, so repeated downloads never pile up.
  const path = await storeDraftPdf(actor.user.id, 'hte-evaluation', built.bytes);
  const signedUrl = path ? await signPdfDownload(path, built.filename) : null;
  if (!signedUrl) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not prepare the download.' });
  return mobileBffOk({ signedUrl });
}
