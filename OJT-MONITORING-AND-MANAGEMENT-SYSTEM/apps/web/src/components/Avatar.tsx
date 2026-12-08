'use client';

import React, { useEffect, useState } from 'react';

export const initialOf = (name: string) => (name.trim()[0] ?? '?').toUpperCase();

/** A person's Profile Photo, or their initial when there is none (ADR 0016). Size and tint are Tailwind classes. */
export default function Avatar({ name, url, sizeClass = 'h-9 w-9', textClass = 'text-sm', tintClass = 'bg-emerald-100 text-emerald-800', className = '' }: {
  name: string; url?: string | null; sizeClass?: string; textClass?: string; tintClass?: string; className?: string;
}) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  if (url && !broken) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" aria-hidden onError={() => setBroken(true)} className={`${sizeClass} shrink-0 rounded-full object-cover ${className}`} />;
  }
  return <span aria-hidden className={`${sizeClass} ${textClass} ${tintClass} flex shrink-0 items-center justify-center rounded-full font-bold ${className}`}>{initialOf(name)}</span>;
}
