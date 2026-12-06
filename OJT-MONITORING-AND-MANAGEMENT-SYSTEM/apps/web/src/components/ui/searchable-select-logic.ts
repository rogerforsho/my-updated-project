// Pure filtering for SearchableSelect (no imports, so node can run it in unit tests).

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
  /** Extra text the search should match (e.g. program, ID). */
  searchText?: string;
  disabled?: boolean;
  /** Shown as a tooltip and read by screen readers when the row is disabled. */
  disabledReason?: string;
}

export interface SelectTab<T extends SelectOption> {
  id: string;
  label: string;
  match: (option: T) => boolean;
}

export function matchesQuery(option: SelectOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${option.label} ${option.sublabel ?? ''} ${option.searchText ?? ''}`.toLowerCase();
  return q.split(/\s+/).every((word) => hay.includes(word));
}

export function filterOptions<T extends SelectOption>(options: T[], query: string, tab?: SelectTab<T>): T[] {
  return options.filter((o) => (!tab || tab.match(o)) && matchesQuery(o, query));
}

/** Tab counts ignore the search text so the numbers do not jump while typing. */
export function tabCounts<T extends SelectOption>(options: T[], tabs: SelectTab<T>[]): Record<string, number> {
  return Object.fromEntries(tabs.map((t) => [t.id, options.filter(t.match).length]));
}

/** Next enabled row for arrow keys, wrapping; -1 when nothing is selectable. */
export function nextEnabled(options: SelectOption[], from: number, step: 1 | -1): number {
  const n = options.length;
  if (from < 0 && step < 0) from = 0; // no active row yet: Up starts from the last one
  for (let i = 1; i <= n; i++) {
    const idx = (((from + step * i) % n) + n) % n;
    if (!options[idx].disabled) return idx;
  }
  return -1;
}
