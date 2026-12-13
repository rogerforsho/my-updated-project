'use client';
import { useMemo } from 'react';
import Avatar from '@/src/components/Avatar';
import { createClient } from '@/src/lib/supabase/client';
import { useProfilePhotos } from '@/src/components/useProfilePhotos';

/** Signed photo URLs for a list of students in one lookup (ADR 0016: a Supervisor sees photos of students actively placed with them). */
export function useStudentPhotos(userIds: readonly (string | null | undefined)[]) {
  const supabase = useMemo(() => createClient(), []);
  return useProfilePhotos(supabase, userIds);
}

const TINT = 'bg-[color-mix(in_srgb,var(--cdm-green)_12%,transparent)] text-[var(--cdm-green)]';

/** One student's photo or initial, for pages that show a single student. Lists call useStudentPhotos once and use Avatar directly. */
export default function StudentAvatar({ userId, name, sizeClass = 'h-10 w-10', textClass = 'text-base' }: { userId: string; name: string; sizeClass?: string; textClass?: string }) {
  const photos = useStudentPhotos([userId]);
  return <Avatar name={name} url={photos[userId]} sizeClass={sizeClass} textClass={textClass} tintClass={TINT} />;
}

export { TINT as STUDENT_AVATAR_TINT };
