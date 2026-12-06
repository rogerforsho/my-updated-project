import { getTrustedActor } from '@/src/lib/trusted-actor';
import { readLimitedJson } from '@/src/lib/read-limited-json';
import { recordAuditEvent } from '@/src/lib/audit';
import { zipStore, type ZipEntry } from '@/src/lib/zip';
import { authActionLimit } from '@/src/services/auth/internal';
import { isTraineeFormScores } from '@ojt/shared';
import { TRAINEE_PDF_SELECT, traineePdfFor, type TraineeEvaluationRow } from '@/src/lib/evaluation-pdf-server';

export const runtime = 'nodejs';

const MAX_FORMS = 50;
const MAX_BYTES = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status: number, message: string) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * One ZIP of the Supervisor evaluation forms (PDF) the Coordinator selected. Rows are read with the Coordinator's own
 * session, so Row Level Security keeps this to their department; evaluations recorded before the new form are skipped.
 */
export async function POST(request: Request) {
  // Cookie-authenticated POST: refuse requests that come from another site.
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== request.headers.get('host')) return json(403, 'Access denied.');

  const { supabase, user, profile } = await getTrustedActor();
  if (!user || !profile || profile.account_status !== 'active' || profile.role !== 'Coordinator') return json(403, 'Access denied.');

  const limited = await authActionLimit('report_upload', user.id, 10, 3600, 'user');
  if (limited) return json(limited.code === 'RATE_LIMITED' ? 429 : 503, limited.message);

  const parsed = await readLimitedJson(request, 16 * 1024);
  const body = parsed.data as { evaluation_ids?: unknown } | null;
  const ids = body && typeof body === 'object' ? body.evaluation_ids : null;
  if (parsed.error || !Array.isArray(ids) || ids.length < 1 || !ids.every((i) => typeof i === 'string' && UUID.test(i)))
    return json(400, 'The request could not be read.');
  const unique = [...new Set(ids as string[])];
  if (unique.length > MAX_FORMS) return json(400, `Select up to ${MAX_FORMS} evaluations at a time.`);

  const { data, error } = await supabase.from('evaluations').select(`evaluation_id, ${TRAINEE_PDF_SELECT}`).in('evaluation_id', unique);
  if (error) return json(500, 'Could not collect the evaluations.');
  const rows = ((data ?? []) as unknown as (TraineeEvaluationRow & { evaluation_id: string })[]).filter((r) => isTraineeFormScores(r.rubric_scores));
  if (!rows.length) return json(404, 'None of the selected evaluations has a printable form.');

  try {
    const entries: ZipEntry[] = [];
    const used = new Set<string>();
    let bytes = 0;
    for (const row of rows) {
      const built = await traineePdfFor(row);
      bytes += built.bytes.length;
      if (bytes > MAX_BYTES) return json(413, 'The selection is too large. Select fewer evaluations.');
      let name = built.filename;
      for (let n = 2; used.has(name); n++) name = built.filename.replace(/\.pdf$/i, `_${n}.pdf`);
      used.add(name);
      entries.push({ name, data: built.bytes });
    }
    await recordAuditEvent({ actor_user_id: user.id, action: 'EVALUATION_FORMS_EXPORTED', entity_type: 'evaluation', details: { forms: entries.length } });
    return new Response(Buffer.from(zipStore(entries)), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': 'attachment; filename="supervisor-evaluations.zip"',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return json(500, 'Could not build the forms.');
  }
}
