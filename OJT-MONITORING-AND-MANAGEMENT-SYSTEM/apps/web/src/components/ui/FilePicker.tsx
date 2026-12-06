'use client';

import { useState } from 'react';

/** Styled file chooser: a button, the chosen file name, and a clear control. Replaces the raw browser input. */
export function FilePicker({ accept, onPick, file, disabled, required, label = 'Choose file', className = '' }: {
  accept?: string; disabled?: boolean; required?: boolean; label?: string; className?: string;
  /** Controlled name display: pass the selected file (or null). Omit to let the picker remember the name itself. */
  file?: File | null;
  /** `input` lets the caller reset `input.value` (e.g. to allow re-picking the same file). */
  onPick: (file: File | null, input: HTMLInputElement) => void;
}) {
  const [own, setOwn] = useState('');
  const shown = file !== undefined ? (file?.name ?? '') : own;
  return (
    <label className={`inline-flex max-w-full cursor-pointer items-center gap-2.5 rounded-xl focus-within:ring-2 focus-within:ring-[var(--cdm-green)] ${disabled ? 'pointer-events-none opacity-50' : ''} ${className}`}>
      <span className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">{label}</span>
      <span className="truncate text-xs text-slate-500" title={shown || undefined}>{shown || 'No file selected'}</span>
      <input type="file" className="sr-only" accept={accept} disabled={disabled} required={required}
        onChange={(e) => { const f = e.target.files?.[0] ?? null; setOwn(f?.name ?? ''); onPick(f, e.target); }} />
    </label>
  );
}
