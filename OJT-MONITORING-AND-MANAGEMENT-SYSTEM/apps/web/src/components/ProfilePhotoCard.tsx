'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/src/lib/supabase/client';
import { PROFILE_PHOTO_BUCKET, profilePhotoPath } from '@ojt/shared';
import { centredSquare, PROFILE_PHOTO_SIZE } from '@/src/lib/profile-photo';
import { removeProfilePhoto, uploadProfilePhoto } from '@/src/services/profilePhoto';

/** Crops the chosen picture to a centred 512 px square JPEG, which is all the server accepts. */
async function toSquareJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { sx, sy, side } = centredSquare(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PROFILE_PHOTO_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('canvas');
  context.drawImage(bitmap, sx, sy, side, side, 0, 0, PROFILE_PHOTO_SIZE, PROFILE_PHOTO_SIZE);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('jpeg'))), 'image/jpeg', 0.85));
}

/** Settings card where a Coordinator, Supervisor or OJT Advisor sets their own Profile Photo (ADR 0016). */
export default function ProfilePhotoCard({ userId, name }: { userId: string; name: string }) {
  const supabase = useMemo(() => createClient(), []);
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrl(profilePhotoPath(userId), 3600);
    setUrl(data?.signedUrl ? `${data.signedUrl}${data.signedUrl.includes('?') ? '&' : '?'}v=${Date.now()}` : null);
  };
  useEffect(() => { void load(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setMessage(null);
    try {
      if (!file.type.startsWith('image/')) throw new Error('type');
      const blob = await toSquareJpeg(file);
      const form = new FormData();
      form.set('photo', new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
      const result = await uploadProfilePhoto(form);
      if (result.error) setMessage({ ok: false, text: result.error.message });
      else { setMessage({ ok: true, text: 'Photo saved.' }); await load(); }
    } catch {
      setMessage({ ok: false, text: 'That file could not be used. Choose a JPG or PNG picture.' });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    setBusy(true); setMessage(null);
    const result = await removeProfilePhoto();
    setBusy(false);
    if (result.error) setMessage({ ok: false, text: result.error.message });
    else { setUrl(null); setMessage({ ok: true, text: 'Photo removed.' }); }
  };

  return (
    <section aria-labelledby="profile-photo-heading" className="rounded-2xl border border-slate-200/80 bg-white dark:bg-slate-900 dark:border-slate-800 p-5 shadow-2xs">
      <h3 id="profile-photo-heading" className="text-sm font-bold text-slate-900 dark:text-white">Profile photo</h3>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Shown next to your name in chats and video calls, only to the people you work with.</p>
      <div className="mt-4 flex items-center gap-4">
        {url
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={url} alt={`Profile photo of ${name}`} onError={() => setUrl(null)} className="h-20 w-20 rounded-full object-cover border border-slate-200" />
          : <span aria-hidden className="flex h-20 w-20 items-center justify-center rounded-full bg-[#0A3824] text-2xl font-bold text-amber-300">{name ? name[0].toUpperCase() : 'U'}</span>}
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/*" className="sr-only" id="profile-photo-file" onChange={(event) => void choose(event.target.files?.[0])} />
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            className="rounded-lg bg-[#0A3824] px-3 py-2 text-sm font-semibold text-white hover:bg-[#073D29] disabled:opacity-60 cursor-pointer">
            {busy ? 'Working…' : url ? 'Change photo' : 'Upload photo'}
          </button>
          {url && (
            <button type="button" disabled={busy} onClick={() => void remove()}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer">Remove</button>
          )}
        </div>
      </div>
      {message && <p role="status" className={`mt-3 text-xs font-medium ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
    </section>
  );
}
