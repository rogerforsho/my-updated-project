'use client';

import { createPortal } from 'react-dom';
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search, X } from '@/src/components/ui/Icons';
import { filterOptions, nextEnabled, tabCounts, type SelectOption, type SelectTab } from './searchable-select-logic';

export type { SelectOption, SelectTab };

interface Props<T extends SelectOption> {
  options: T[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  'aria-label'?: string;
  disabled?: boolean;
  /** Mirrors <select required>: the form will not submit with nothing chosen. */
  required?: boolean;
  /** Show a clear button on the trigger when a value is set. */
  clearable?: boolean;
  tabs?: SelectTab<T>[];
  defaultTab?: string;
  leading?: (option: T) => ReactNode;
  trailing?: (option: T) => ReactNode;
  /** Footer text; defaults to "N results". */
  footer?: (info: { shown: number; tab?: string }) => ReactNode;
  emptyText?: string;
}

const MAX_H = 380;

/** Searchable single-select. Drop-in for <select>: same value/onChange(id) contract. */
export function SearchableSelect<T extends SelectOption>({
  options, value, onChange, placeholder = 'Select…', searchPlaceholder = 'Search…', disabled, required, clearable,
  tabs, defaultTab, leading, trailing, footer, emptyText = 'No matches.', ...rest
}: Props<T>) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [tabId, setTabId] = useState(defaultTab ?? tabs?.[0]?.id);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; up: boolean } | null>(null);

  const tab = tabs?.find((t) => t.id === tabId);
  const counts = useMemo(() => (tabs ? tabCounts(options, tabs) : {}), [options, tabs]);
  const shown = useMemo(() => filterOptions(options, query, tab), [options, query, tab]);
  const selected = options.find((o) => o.value === value);

  const place = useCallback(() => {
    const r = triggerRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    const up = below < 240 && r.top > below;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left: r.left, width: r.width, up });
  }, []);

  // Fixed positioning escapes the Modal's scroll/overflow clipping; follow the trigger on scroll/resize.
  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !triggerRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function close(refocus = true) {
    setOpen(false); setQuery('');
    if (refocus) triggerRef.current?.focus();
  }
  function pick(o: T) {
    if (o.disabled) return;
    onChange(o.value); close();
  }
  function openPanel() {
    if (disabled) return;
    setActive(Math.max(0, shown.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; } // preventDefault stops the Modal from closing too
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = nextEnabled(shown, active, e.key === 'ArrowDown' ? 1 : -1);
      if (next >= 0) { setActive(next); document.getElementById(`${id}-o${next}`)?.scrollIntoView({ block: 'nearest' }); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (shown[active]) pick(shown[active]);
    }
  }

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={`${id}-list`}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => (open ? close() : openPanel())}
        onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) { e.preventDefault(); openPanel(); } }}
        className="flex w-full items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-left text-sm outline-none transition-colors focus:ring-2 focus:ring-[var(--cdm-green)] focus:border-[var(--cdm-green)] disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {selected ? (
          <>
            {leading?.(selected)}
            <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-white">{selected.label}</span>
            {trailing?.(selected)}
          </>
        ) : (
          <span className="flex-1 text-slate-400">{placeholder}</span>
        )}
        {clearable && selected && !disabled && (
          <span
            role="button" tabIndex={-1} aria-label="Clear selection"
            onClick={(e) => { e.stopPropagation(); onChange(''); }}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          ><X className="h-3.5 w-3.5" aria-hidden="true" /></span>
        )}
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
      </button>
      {/* Keeps native form validation: the form cannot submit while nothing is chosen. */}
      {required && (
        <input tabIndex={-1} aria-hidden="true" required value={value} onChange={() => {}}
          className="pointer-events-none absolute inset-x-0 bottom-0 h-px w-full opacity-0" />
      )}

      {open && pos && createPortal(
        <div
          ref={panelRef}
          style={{ position: 'fixed', left: pos.left, width: pos.width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), maxHeight: MAX_H }}
          tabIndex={-1}
          className="z-[10000] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg outline-none"
          onKeyDown={onKeyDown}
          onBlur={(e) => { // focus left the panel (Tab away): close without stealing focus back
            const to = e.relatedTarget as Node | null;
            if (to && !panelRef.current?.contains(to) && to !== triggerRef.current) close(false);
          }}
        >
          <div className="shrink-0 space-y-2 border-b border-slate-100 dark:border-slate-800 p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                placeholder={searchPlaceholder}
                aria-label="Search options"
                aria-controls={`${id}-list`}
                aria-activedescendant={active >= 0 ? `${id}-o${active}` : undefined}
                autoComplete="off"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 py-2 pl-8 pr-3 text-sm outline-none focus:border-[var(--cdm-green)] focus:ring-1 focus:ring-[var(--cdm-green)]"
              />
            </div>
            {tabs && (
              <div role="tablist" className="flex gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                {tabs.map((t) => (
                  <button
                    key={t.id} type="button" role="tab" aria-selected={t.id === tabId}
                    onClick={() => { setTabId(t.id); setActive(0); searchRef.current?.focus(); }}
                    className={`flex-1 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${t.id === tabId ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'}`}
                  >{t.label} <span className="tabular-nums text-slate-400">({counts[t.id] ?? 0})</span></button>
                ))}
              </div>
            )}
          </div>

          <ul id={`${id}-list`} role="listbox" className="min-h-0 flex-1 overflow-y-auto py-1">
            {shown.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-slate-500">{emptyText}</li>
            ) : shown.map((o, i) => (
              <li
                key={o.value}
                id={`${id}-o${i}`}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                title={o.disabled ? o.disabledReason : undefined}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onClick={() => pick(o)}
                className={`flex items-center gap-3 px-3 py-2.5 ${o.disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${i === active && !o.disabled ? 'bg-slate-50 dark:bg-slate-800' : ''}`}
              >
                {leading?.(o)}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{o.label}</p>
                  {o.sublabel && <p className="truncate font-mono text-xs text-slate-500">{o.sublabel}</p>}
                  {o.disabled && o.disabledReason && <span className="sr-only">{o.disabledReason}</span>}
                </div>
                {trailing?.(o)}
                {o.value === value && <Check className="h-4 w-4 shrink-0 text-[var(--cdm-green)]" aria-hidden="true" />}
              </li>
            ))}
          </ul>

          <div className="shrink-0 border-t border-slate-100 dark:border-slate-800 px-3 py-2 text-xs text-slate-500">
            {footer ? footer({ shown: shown.length, tab: tabId }) : `${shown.length} result${shown.length === 1 ? '' : 's'}`}
          </div>
        </div>,
        document.body, // a transformed ancestor would otherwise offset position:fixed
      )}
    </div>
  );
}
