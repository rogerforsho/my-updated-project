import type { ReactNode } from 'react';

/** The one header every Supervisor page uses: the landing page's dot pill, a bold title, one plain line, the main action on the right. */
export function PageHeader({ eyebrow, title, children, action }: { eyebrow: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-xs font-bold text-[var(--cdm-olive)]">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--cdm-olive)]" aria-hidden="true" />{eyebrow}
        </p>
        <h1 className="mt-3 text-2xl font-extrabold tracking-[-0.03em] text-[var(--foreground)] sm:text-[1.75rem]">{title}</h1>
        {children && <p className="mt-1.5 max-w-2xl text-sm leading-6 text-[var(--text-muted)]">{children}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}
