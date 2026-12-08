import { mobileBffFailure, mobileBffPreamble } from '@/src/lib/mobile-bff';
import { getServiceClient } from '@/src/lib/supabase/service';

export const runtime = 'nodejs';

// Issues a one-time upload token for the caller's own profile photo. The path is fixed, so a new photo replaces the old one.
export async function POST(request: Request) {
  const pre = await mobileBffPreamble(request, { limit: { action: 'avatar_upload', max: 20, windowSeconds: 3600 } });
  if (pre.response) return pre.response;
  const path = `${pre.actor.user.id}/avatar.jpg`;
  const { data, error } = await getServiceClient().storage.from('profile-photos').createSignedUploadUrl(path, { upsert: true });
  if (error || !data?.token)
    return mobileBffFailure({ status: 503, code: 'SERVER_FAILURE', message: 'Could not prepare the photo upload.' });
  return Response.json({ data: { path, token: data.token }, error: null }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
}
