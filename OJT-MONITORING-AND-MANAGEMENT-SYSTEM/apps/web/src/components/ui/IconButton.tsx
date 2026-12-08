import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** Small icon-only button. `label` is required: it is the tooltip and the accessible name. */
export function IconButton({ label, tone = 'neutral', children, className = '', ...props }:
  { label: string; tone?: 'neutral' | 'danger'; children: ReactNode } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'>) {
  const color = tone === 'danger'
    ? 'text-rose-600 hover:bg-rose-50 focus-visible:ring-rose-400'
    : 'text-slate-500 hover:bg-slate-100 focus-visible:ring-[var(--cdm-green)]';
  return (
    <button type="button" title={label} aria-label={label}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 disabled:opacity-50 ${color} ${className}`} {...props}>
      {children}
    </button>
  );
}
