import { timingSafeEqual } from 'node:crypto';
import { getServiceClient } from '@/src/lib/supabase/service';

export const runtime = 'nodejs';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

function sameSecret(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

// Housekeeping for Video Calls (ADR 0014): saves missed/lapsed/stale calls and sends each scheduled call's 15-minute
// reminder once. Joining never depends on this running (the database re-checks the clock), so a late run is harmless.
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'Worker is not configured.' }, { status: 503 });
  if (!sameSecret(request.headers.get('authorization') || '', `Bearer ${secret}`))
    return Response.json({ error: 'Unauthorized.' }, { status: 401, headers: NO_STORE });

  const { data, error } = await getServiceClient().rpc('process_video_call_housekeeping');
  if (error) return Response.json({ error: 'Video calls are temporarily unavailable.' }, { status: 503, headers: NO_STORE });
  const row = Array.isArray(data) ? data[0] : data;
  return Response.json({ expired: row?.expired ?? 0, reminded: row?.reminded ?? 0 }, { status: 200, headers: NO_STORE });
}
