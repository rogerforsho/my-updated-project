/** Hours or step progress. `value` and `max` are in the same unit; the bar never overflows. */
export default function ProgressBar({ value, max, label }: { value: number; max: number; label: string }) {
  const percent = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div className="min-w-[8rem]">
      <div
        role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}
        className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      >
        <div className="h-full rounded-full bg-[var(--cdm-green)] dark:bg-[var(--cdm-green-light)] transition-[width]" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">{Math.round(value)} / {max} hrs · {percent}%</p>
    </div>
  );
}
