import { timingSafeEqual } from 'node:crypto';
import { getServiceClient } from '@/src/lib/supabase/service';
import { MEDIA_RETENTION_MONTHS } from '@ojt/shared';

export const runtime = 'nodejs';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };
const BATCH = 200;
const MAX_BATCHES = 5; // a larger backlog drains over the following weeks

function sameSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Deletes selfie files and raw GPS 12 months after a student's last attendance (ADR 0017).
// Storage objects go first; the database paths are only cleared once the bytes are gone, so a failure retries next run.
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'Worker is not configured.' }, { status: 503 });
  if (!sameSecret(request.headers.get('authorization') || '', `Bearer ${secret}`))
    return Response.json({ error: 'Unauthorized.' }, { status: 401, headers: NO_STORE });

  const service = getServiceClient();
  let scrubbed = 0;
  let filesRemoved = 0;

  for (let i = 0; i < MAX_BATCHES; i++) {
    const { data: rows, error } = await service.rpc('list_expired_attendance_media', { p_months: MEDIA_RETENTION_MONTHS, p_limit: BATCH });
    if (error) return Response.json({ error: 'Retention check is temporarily unavailable.', scrubbed, filesRemoved }, { status: 503, headers: NO_STORE });
    if (!rows?.length) break;

    const paths = rows.flatMap((r: { time_in_selfie_path: string | null; time_out_selfie_path: string | null }) => [r.time_in_selfie_path, r.time_out_selfie_path])
      // Only bucket-relative paths are removable; absolute URLs are legacy values with nothing of ours to delete.
      .filter((p: string | null): p is string => !!p && !p.startsWith('https://'));
    if (paths.length) {
      const { error: removeError } = await service.storage.from('attendance-selfies').remove(paths);
      if (removeError) return Response.json({ error: 'Selfie files could not be removed.', scrubbed, filesRemoved }, { status: 503, headers: NO_STORE });
      filesRemoved += paths.length;
    }

    const { data: n, error: scrubError } = await service.rpc('scrub_attendance_media', { p_ids: rows.map((r: { attendance_id: string }) => r.attendance_id) });
    if (scrubError) return Response.json({ error: 'Attendance media could not be cleared.', scrubbed, filesRemoved }, { status: 503, headers: NO_STORE });
    scrubbed += Number(n ?? 0);
    if (rows.length < BATCH) break;
  }

  return Response.json({ scrubbed, filesRemoved }, { status: 200, headers: NO_STORE });
}

export const GET = POST;
