import { useEffect, useState } from 'react';
import { cacheEntriesFromSigned, idsToFetch, PHOTO_URL_SECONDS, PROFILE_PHOTO_BUCKET, profilePhotoPath, type PhotoCacheEntry } from '@ojt/shared';
import { supabase } from './supabase';

// Other people's Profile Photos (ADR 0016). One cache for the app; the storage policy decides who is visible, so a person we
// may not see simply comes back without a URL and the screen shows their initial. Offline or failed lookups cache nothing.
const cache = new Map<string, PhotoCacheEntry>();
const pending = new Map<string, Promise<void>>();

async function fetchPhotos(ids: string[]) {
  const key = [...ids].sort().join(',');
  let request = pending.get(key);
  if (!request) {
    request = (async () => {
      const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrls(ids.map(profilePhotoPath), PHOTO_URL_SECONDS);
      for (const [id, entry] of cacheEntriesFromSigned(ids, data, Date.now())) cache.set(id, entry);
    })().catch(() => {}).finally(() => { pending.delete(key); });
    pending.set(key, request);
  }
  await request;
}

/** Signed photo URLs for the people shown on a screen, in one lookup. Hidden or missing photos map to null. */
export function usePersonPhotos(userIds: readonly (string | null | undefined)[]): Record<string, string | null> {
  const [, setVersion] = useState(0);
  const key = [...new Set(userIds.filter(Boolean) as string[])].sort().join(',');
  useEffect(() => {
    const wanted = idsToFetch(key ? key.split(',') : [], cache, Date.now());
    if (!wanted.length) return;
    let cancelled = false;
    void fetchPhotos(wanted).then(() => { if (!cancelled) setVersion(v => v + 1); });
    return () => { cancelled = true; };
  }, [key]);
  const now = Date.now();
  const result: Record<string, string | null> = {};
  for (const id of key ? key.split(',') : []) {
    const hit = cache.get(id);
    result[id] = hit && hit.expiresAt > now ? hit.url : null;
  }
  return result;
}
