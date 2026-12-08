// Profile Photo rules shared by the upload action, the Settings card and tests (ADR 0016). No framework imports.

export const PROFILE_PHOTO_BUCKET = 'profile-photos';
export const PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
export const PROFILE_PHOTO_SIZE = 512;
/** Roles that set a photo on the web; students use the mobile app and Super Admin has none. */
export const PROFILE_PHOTO_WEB_ROLES = ['Coordinator', 'Supervisor', 'Advisor'] as const;

/** One fixed object per person, so a new photo replaces the old one. */
export const profilePhotoPath = (userId: string) => `${userId}/avatar.jpg`;

export const canSetProfilePhoto = (role: string | null | undefined) =>
  (PROFILE_PHOTO_WEB_ROLES as readonly string[]).includes(String(role));

/** A JPEG starts with FF D8 FF; the bucket also checks the MIME type, this stops a renamed file. */
export const looksLikeJpeg = (bytes: Uint8Array) => bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** The largest centred square of a picture, so a wide photo is cropped, never stretched. */
export function centredSquare(width: number, height: number) {
  const side = Math.min(width, height);
  return { sx: Math.floor((width - side) / 2), sy: Math.floor((height - side) / 2), side };
}

export interface PhotoCacheEntry { url: string | null; expiresAt: number }
/** A signed URL lasts an hour; refresh a little early. A missing photo is rechecked sooner, so a new upload shows up. */
export const PHOTO_URL_TTL_MS = 50 * 60 * 1000;
export const PHOTO_MISSING_TTL_MS = 2 * 60 * 1000;
export const PHOTO_URL_SECONDS = 3600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which people still need a lookup: unique, valid ids that are not cached or whose entry has expired. */
export function idsToFetch(ids: readonly (string | null | undefined)[], cache: ReadonlyMap<string, PhotoCacheEntry>, now: number): string[] {
  const wanted = new Set<string>();
  for (const id of ids) {
    if (!id || !UUID.test(id)) continue;
    const hit = cache.get(id);
    if (!hit || hit.expiresAt <= now) wanted.add(id);
  }
  return [...wanted];
}

/** Turns the storage answer (path plus URL or error) into cache entries; anything without a URL becomes "no photo". */
export function cacheEntriesFromSigned(
  ids: readonly string[],
  signed: readonly { path: string | null; signedUrl?: string | null }[] | null,
  now: number,
): Map<string, PhotoCacheEntry> {
  const byPath = new Map((signed ?? []).map((item) => [item.path, item.signedUrl ?? null]));
  const entries = new Map<string, PhotoCacheEntry>();
  for (const id of ids) {
    const url = byPath.get(profilePhotoPath(id)) ?? null;
    entries.set(id, { url, expiresAt: now + (url ? PHOTO_URL_TTL_MS : PHOTO_MISSING_TTL_MS) });
  }
  return entries;
}
