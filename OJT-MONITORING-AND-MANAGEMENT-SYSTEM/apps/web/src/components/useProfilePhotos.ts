'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cacheEntriesFromSigned, idsToFetch, PHOTO_URL_SECONDS, PROFILE_PHOTO_BUCKET, profilePhotoPath, type PhotoCacheEntry } from '@/src/lib/profile-photo';

// One cache for the whole page, so the contact list, the header and the message bubbles share a lookup (ADR 0016).
// Storage policy decides who is visible; a person we may not see simply comes back without a URL.
const cache = new Map<string, PhotoCacheEntry>();
const pending = new Map<string, Promise<void>>();

async function fetchPhotos(supabase: SupabaseClient, ids: string[]) {
  const key = [...ids].sort().join(',');
  let request = pending.get(key);
  if (!request) {
    request = (async () => {
      const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrls(ids.map(profilePhotoPath), PHOTO_URL_SECONDS);
      for (const [id, entry] of cacheEntriesFromSigned(ids, data, Date.now())) cache.set(id, entry);
    })().catch(() => {
      // A network failure is not "no photo": cache nothing so the next render tries again.
    }).finally(() => { pending.delete(key); });
    pending.set(key, request);
  }
  await request;
}

/** Signed photo URLs for the people shown on screen, in one lookup. Missing or hidden photos map to null (show the initial). */
export function useProfilePhotos(supabase: SupabaseClient, userIds: readonly (string | null | undefined)[]): Record<string, string | null> {
  const [, setVersion] = useState(0);
  const key = [...new Set(userIds.filter(Boolean) as string[])].sort().join(',');

  useEffect(() => {
    const wanted = idsToFetch(key ? key.split(',') : [], cache, Date.now());
    if (!wanted.length) return;
    let cancelled = false;
    void fetchPhotos(supabase, wanted).then(() => { if (!cancelled) setVersion((v) => v + 1); });
    return () => { cancelled = true; };
  }, [supabase, key]);

  const result: Record<string, string | null> = {};
  const now = Date.now();
  for (const id of key ? key.split(',') : []) {
    const hit = cache.get(id);
    result[id] = hit && hit.expiresAt > now ? hit.url : null;
  }
  return result;
}
