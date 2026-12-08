interface StatCardProps {
  label: string;
  value: number | string;
  note?: string;
  /** Amber number for figures that need action. */
  alert?: boolean;
  onClick?: () => void;
  active?: boolean;
}

/** One headline figure. Pass onClick to make it a filter button. */
export default function StatCard({ label, value, note, alert, onClick, active }: StatCardProps) {
  const body = (
    <>
      <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`mt-1.5 text-4xl font-bold tabular-nums leading-none ${alert ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-white'}`}>{value}</p>
      {note && <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{note}</p>}
    </>
  );
  const box = `rounded-2xl border bg-white dark:bg-slate-900 shadow-xs px-5 py-5 text-left ${active ? 'border-[var(--cdm-green)] ring-1 ring-[var(--cdm-green)]' : 'border-slate-200/80 dark:border-slate-800'}`;
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={!!active} className={`${box} w-full cursor-pointer transition-colors hover:bg-[#F7FAF6] dark:hover:bg-slate-800/50`}>{body}</button>
    : <div className={box}>{body}</div>;
}
