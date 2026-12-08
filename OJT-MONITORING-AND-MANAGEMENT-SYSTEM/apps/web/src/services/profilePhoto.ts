'use server';

import { getTrustedActor } from '@/src/lib/trusted-actor';
import { getServiceClient } from '@/src/lib/supabase/service';
import { recordAuditEvent } from '@/src/lib/audit';
import { authActionLimit } from '@/src/services/auth/internal';
import { canSetProfilePhoto, looksLikeJpeg, PROFILE_PHOTO_MAX_BYTES } from '@/src/lib/profile-photo';
import { PROFILE_PHOTO_BUCKET, profilePhotoPath, type AppResult } from '@ojt/shared';

// Profile Photos (ADR 0016). Only the signed-in person writes their own photo, through this server action, so the
// rate limit and the file checks cannot be skipped; direct client writes to the bucket stay blocked by storage policy.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (code: 'FORBIDDEN' | 'VALIDATION_FAILURE' | 'SERVER_FAILURE' | 'RATE_LIMITED', message: string): AppResult<null> => ({ data: null, error: { code, message } });

/** Save the signed-in Coordinator, Supervisor or OJT Advisor's own photo (a 512 px square JPEG made in the browser). */
export async function uploadProfilePhoto(formData: FormData): Promise<AppResult<null>> {
  const { user, profile } = await getTrustedActor();
  if (!user || !canSetProfilePhoto(profile?.role)) return fail('FORBIDDEN', 'Only OJT Coordinators, Supervisors and OJT Advisors can set a profile photo here.');
  const file = formData.get('photo');
  if (!(file instanceof File) || file.size < 1 || file.size > PROFILE_PHOTO_MAX_BYTES) return fail('VALIDATION_FAILURE', 'Choose a photo smaller than 2 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!looksLikeJpeg(bytes)) return fail('VALIDATION_FAILURE', 'The photo must be a JPEG picture.');
  const limited = await authActionLimit('avatar_upload', user.id, 20, 3600, 'user');
  if (limited) return { data: null, error: limited };
  const { error } = await getServiceClient().storage.from(PROFILE_PHOTO_BUCKET)
    .upload(profilePhotoPath(user.id), bytes, { contentType: 'image/jpeg', upsert: true, cacheControl: '3600' });
  if (error) return fail('SERVER_FAILURE', 'Could not save your photo. Please try again.');
  return { data: null, error: null };
}

/** Remove the signed-in person's own photo; they go back to the initial. */
export async function removeProfilePhoto(): Promise<AppResult<null>> {
  const { user, profile } = await getTrustedActor();
  if (!user || !canSetProfilePhoto(profile?.role)) return fail('FORBIDDEN', 'Only OJT Coordinators, Supervisors and OJT Advisors can change a profile photo here.');
  const { error } = await getServiceClient().storage.from(PROFILE_PHOTO_BUCKET).remove([profilePhotoPath(user.id)]);
  if (error) return fail('SERVER_FAILURE', 'Could not remove your photo. Please try again.');
  return { data: null, error: null };
}

/** Super Admin (MFA aal2, enforced by getTrustedActor) removes an inappropriate photo of any account. It cannot view photos. */
export async function adminRemoveProfilePhoto(userId: string): Promise<AppResult<null>> {
  const { user, profile } = await getTrustedActor();
  if (!user || profile?.role !== 'Admin') return fail('FORBIDDEN', 'Only a Super Admin can remove another account\'s photo.');
  if (!UUID.test(String(userId))) return fail('VALIDATION_FAILURE', 'Choose an account.');
  const { error } = await getServiceClient().storage.from(PROFILE_PHOTO_BUCKET).remove([profilePhotoPath(userId)]);
  if (error) return fail('SERVER_FAILURE', 'Could not remove the photo. Please try again.');
  await recordAuditEvent({ actor_user_id: user.id, action: 'PROFILE_PHOTO_REMOVED', entity_type: 'user', entity_id: userId, details: {} });
  return { data: null, error: null };
}
