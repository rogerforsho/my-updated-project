import Link from 'next/link';

interface Props {
  /** True when any filter differs from its default. Renders nothing otherwise. */
  active: boolean;
  /** Client pages: reset handler. */
  onClear?: () => void;
  /** Server pages: URL that drops the filters. */
  href?: string;
}

const cls = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50';

/** Hint plus reset for filtered lists, so an empty view is never a dead end. */
export function ClearFilters({ active, onClear, href }: Props) {
  if (!active) return null;
  return href
    ? <Link href={href} className={cls}>Clear filters</Link>
    : <button type="button" onClick={onClear} className={cls}>Clear filters</button>;
}
