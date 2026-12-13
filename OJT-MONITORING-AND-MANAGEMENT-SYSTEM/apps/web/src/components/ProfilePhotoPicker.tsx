'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/src/lib/supabase/client';
import { PROFILE_PHOTO_BUCKET, profilePhotoPath } from '@ojt/shared';
import { centredSquare, PROFILE_PHOTO_CHANGED, PROFILE_PHOTO_SIZE } from '@/src/lib/profile-photo';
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

const CameraIcon = ({ className = 'h-4 w-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />
  </svg>
);

/**
 * The person's own Profile Photo (ADR 0016): one large round picture with a camera badge. Tap it to choose a picture; it is
 * cropped, shown at once and saved in the background. With a photo, the badge opens Change / Remove. Drag a picture onto it too.
 */
export default function ProfilePhotoPicker({ userId, name }: { userId: string; name: string }) {
  const supabase = useMemo(() => createClient(), []);
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [drag, setDrag] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrl(profilePhotoPath(userId), 3600);
    setUrl(data?.signedUrl ? `${data.signedUrl}${data.signedUrl.includes('?') ? '&' : '?'}v=${Date.now()}` : null);
  };
  useEffect(() => { void load(); }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const choose = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true); setMessage(null); setMenu(false);
    try {
      if (!file.type.startsWith('image/')) throw new Error('type');
      const blob = await toSquareJpeg(file);
      setPreview(URL.createObjectURL(blob)); // shown at once, before the upload finishes
      const form = new FormData();
      form.set('photo', new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
      const result = await uploadProfilePhoto(form);
      if (result.error) { setPreview(null); setMessage({ ok: false, text: result.error.message }); }
      else { await load(); setPreview(null); window.dispatchEvent(new Event(PROFILE_PHOTO_CHANGED)); setMessage({ ok: true, text: 'Profile photo updated.' }); }
    } catch {
      setPreview(null);
      setMessage({ ok: false, text: 'That file could not be used. Choose a JPG or PNG picture.' });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  const remove = async () => {
    setMenu(false); setBusy(true); setMessage(null);
    const result = await removeProfilePhoto();
    setBusy(false);
    if (result.error) setMessage({ ok: false, text: result.error.message });
    else { setUrl(null); window.dispatchEvent(new Event(PROFILE_PHOTO_CHANGED)); setMessage({ ok: true, text: 'Profile photo removed.' }); }
  };

  const shown = preview ?? url;
  const openPicker = () => input.current?.click();

  return (
    <div className="relative w-fit">
      <input ref={input} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a profile photo" onChange={(event) => void choose(event.target.files?.[0])} />
      <button type="button" disabled={busy} onClick={() => (shown ? setMenu((open) => !open) : openPicker())}
        onDragOver={(event) => { event.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(event) => { event.preventDefault(); setDrag(false); void choose(event.dataTransfer.files?.[0]); }}
        aria-label={shown ? 'Change or remove profile photo' : 'Add a profile photo'} aria-haspopup={shown ? 'menu' : undefined} aria-expanded={shown ? menu : undefined}
        className={`group relative grid h-24 w-24 place-items-center overflow-hidden rounded-full border-4 border-white bg-[#0A3824] text-amber-300 shadow-md outline-none transition-transform focus-visible:ring-2 focus-visible:ring-[var(--cdm-green)] focus-visible:ring-offset-2 active:scale-95 dark:border-slate-900 ${drag ? 'scale-105 ring-2 ring-amber-400' : ''}`}>
        {shown
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={shown} alt="" onError={() => { if (!preview) setUrl(null); }} className="h-full w-full object-cover" />
          : <span className="flex flex-col items-center gap-0.5 text-xs font-semibold"><CameraIcon className="h-6 w-6" />Add</span>}
        {busy && <span className="absolute inset-0 grid place-items-center bg-black/45"><span className="h-6 w-6 animate-spin rounded-full border-2 border-white/40 border-t-white" /></span>}
        {shown && !busy && <span className="absolute inset-0 grid place-items-center bg-black/0 text-transparent transition-colors group-hover:bg-black/35 group-hover:text-white"><CameraIcon className="h-6 w-6" /></span>}
      </button>
      {shown && (
        <span aria-hidden className="pointer-events-none absolute -bottom-0.5 -right-0.5 grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-slate-100 text-slate-700 shadow dark:border-slate-900 dark:bg-slate-700 dark:text-white"><CameraIcon /></span>
      )}
      {menu && shown && (
        <>
          <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-10 cursor-default" onClick={() => setMenu(false)} />
          <div role="menu" className="absolute left-0 top-full z-20 mt-2 w-48 rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); openPicker(); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"><CameraIcon />Upload new photo</button>
            <button type="button" role="menuitem" onClick={() => void remove()} className="flex w-full items-center gap-2 px-3 py-2 text-left text-red-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">Remove photo</button>
          </div>
        </>
      )}
      {message && <p role="status" className={`absolute left-28 top-1/2 w-44 -translate-y-1/2 text-xs font-medium ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}>{message.text}</p>}
    </div>
  );
}
