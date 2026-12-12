import { mobileBffFailure, mobileBffOk, mobileBffPreamble, rejectIfOjtCompleted } from '@/src/lib/mobile-bff';
import { buildEndorsementDraftPdf, buildWaiverDraftPdf } from '@/src/lib/requirementPdfs';
import { loadRequirementContext, signRequirementDownload, storeDraftPdf } from '@/src/lib/requirements-server';

export const runtime = 'nodejs';

/** Steps 3 and 4 (ADR 0012): an unsigned, pre-filled draft the student prints, has signed and uploads. Nothing is submitted. */
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, {
    beforeLimit: rejectIfOjtCompleted,
    limit: { action: 'report_upload', max: 20, windowSeconds: 3600 },
    body: { maxBytes: 1024, label: 'Draft request' },
  });
  if (pre.response) return pre.response;
  const { actor, body } = pre;

  const stepId = body.step_id;
  if (stepId !== 'endorsement' && stepId !== 'waiver')
    return mobileBffFailure({ status: 400, code: 'VALIDATION_FAILURE', message: 'Choose the Endorsement Letter or the Parent/Guardian Consent Waiver.' });
  const ctx = await loadRequirementContext(actor.studentId);
  if (!ctx) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not load your record.' });
  const step = ctx.steps.find(s => s.id === stepId);
  if (!step?.unlocked)
    return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Finish the earlier requirement steps first.' });
  if (stepId === 'endorsement' && !ctx.placement)
    return mobileBffFailure({ status: 409, code: 'FORBIDDEN', message: 'Submit your Placement Form with the company details first.' });

  let bytes: Uint8Array;
  try {
    bytes = stepId === 'endorsement' ? await buildEndorsementDraftPdf(ctx.facts, ctx.placement!) : await buildWaiverDraftPdf(ctx.facts, ctx.placement);
  } catch {
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not build the draft.' });
  }
  const path = await storeDraftPdf(actor.user.id, stepId, bytes);
  const signedUrl = path ? await signRequirementDownload(path, ctx.facts, stepId, '-Draft') : null;
  if (!signedUrl) return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not prepare the draft download.' });
  return mobileBffOk({ signedUrl });
}
