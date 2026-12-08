// Profile Photo location and the lookup cache rules shared by web and mobile (ADR 0016). No framework imports.

export const PROFILE_PHOTO_BUCKET = 'profile-photos';

/** One fixed object per person, so a new photo replaces the old one. */
export const profilePhotoPath = (userId: string) => `${userId}/avatar.jpg`;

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
