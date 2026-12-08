import { getTrustedActor } from '@/src/lib/trusted-actor';
import { isTraineeFormScores } from '@ojt/shared';
import {
  HTE_PDF_SELECT, TRAINEE_PDF_SELECT, htePdfFor, traineePdfFor, type HteEvaluationRow, type TraineeEvaluationRow,
} from '@/src/lib/evaluation-pdf-server';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (status: number, message: string) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * The filled-in evaluation form as a PDF. ?type=trainee is the Supervisor's Evaluation Form for Practicum Trainees
 * (Supervisor who wrote it, or the department's Coordinator); ?type=hte is the student's HTE evaluation (Coordinator only,
 * Supervisors never see it). Row Level Security on the signed-in user's client decides what each person can read.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const type = new URL(request.url).searchParams.get('type');
  if (!UUID.test(id) || (type !== 'trainee' && type !== 'hte')) return fail(400, 'Invalid request.');

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || !profile || profile.account_status !== 'active') return fail(403, 'Access denied.');
  const allowed = type === 'trainee' ? profile.role === 'Supervisor' || profile.role === 'Coordinator' : profile.role === 'Coordinator';
  if (!allowed) return fail(403, 'Access denied.');

  try {
    let built;
    if (type === 'trainee') {
      const { data, error } = await supabase.from('evaluations').select(TRAINEE_PDF_SELECT).eq('evaluation_id', id).maybeSingle();
      if (error) return fail(500, 'Could not build the form.');
      const row = data as unknown as TraineeEvaluationRow | null;
      if (!row) return fail(404, 'Evaluation not found.');
      if (!isTraineeFormScores(row.rubric_scores)) return fail(404, 'This evaluation was recorded before the new form, so there is no form to print.');
      built = await traineePdfFor(row);
    } else {
      const { data, error } = await supabase.from('hte_evaluations').select(HTE_PDF_SELECT).eq('hte_evaluation_id', id).maybeSingle();
      if (error) return fail(500, 'Could not build the form.');
      if (!data) return fail(404, 'Evaluation not found.');
      built = await htePdfFor(data as unknown as HteEvaluationRow);
    }
    return new Response(Buffer.from(built.bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${built.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return fail(500, 'Could not build the form.');
  }
}
