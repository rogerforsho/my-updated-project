import type { ReactNode } from 'react';
import { Skeleton } from '@/src/components/ui/Skeleton';
import { ListLoading } from '@/src/components/ui/ListLoading';

// Loading shapes for the staff portal's tabs. Each `loading.tsx` picks the one that looks like the page it stands in for, so
// the page appears in place instead of the layout jumping. The shell already fades every tab in, so these do not animate on entry.
export { ListLoading };

const CARD = 'rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800';

function Frame({ children, label = 'Loading' }: { children: ReactNode; label?: string }) {
  return <div className="p-4 sm:p-6 lg:p-8 space-y-5 max-w-7xl mx-auto" aria-busy="true" aria-label={label} role="status">{children}</div>;
}

function Heading({ withAction = false }: { withAction?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="space-y-2">
        <Skeleton className="h-6 w-56 rounded" />
        <Skeleton className="h-3.5 w-80 max-w-full rounded" />
      </div>
      {withAction && <Skeleton className="h-10 w-36 rounded-xl shrink-0" />}
    </div>
  );
}

function Filters() {
  return (
    <div className="flex flex-wrap gap-3">
      <Skeleton className="h-10 w-64 max-w-full rounded-xl" />
      <Skeleton className="h-10 w-32 rounded-xl" />
      <Skeleton className="h-10 w-32 rounded-xl" />
    </div>
  );
}

/** Title, filters, then a table: a header row and body rows. */
export function TableLoading({ rows = 7, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <Frame>
      <Heading />
      <Filters />
      <div className={`${CARD} overflow-hidden`}>
        <div className="flex gap-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-5 py-3.5">
          {Array.from({ length: columns }, (_, i) => <Skeleton key={i} className="h-3 flex-1 rounded" />)}
        </div>
        {Array.from({ length: rows }, (_, row) => (
          <div key={row} className="flex items-center gap-4 border-b border-slate-100 dark:border-slate-800 px-5 py-4 last:border-b-0">
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
            {Array.from({ length: columns - 1 }, (_, i) => <Skeleton key={i} className={`h-3.5 flex-1 rounded ${i === 0 ? 'max-w-[220px]' : ''}`} />)}
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** Title and a grid of cards. */
export function CardGridLoading({ cards = 6 }: { cards?: number }) {
  return (
    <Frame>
      <Heading withAction />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }, (_, i) => (
          <div key={i} className={`${CARD} space-y-3 p-5`}>
            <div className="flex items-center gap-3">
              <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
              <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-2/3 rounded" /><Skeleton className="h-3 w-1/2 rounded" /></div>
            </div>
            <Skeleton className="h-3 w-full rounded" />
            <Skeleton className="h-3 w-4/5 rounded" />
            <Skeleton className="h-8 w-24 rounded-lg" />
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** A conversation list on the left and a thread with a composer on the right. */
export function ChatLoading() {
  return (
    <Frame>
      <div className={`${CARD} grid min-h-[560px] grid-cols-1 overflow-hidden md:grid-cols-[300px_1fr]`}>
        <div className="border-b border-slate-100 dark:border-slate-800 md:border-b-0 md:border-r">
          <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3"><Skeleton className="h-4 w-28 rounded" /></div>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
              <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-2/3 rounded" /><Skeleton className="h-3 w-1/2 rounded" /></div>
            </div>
          ))}
        </div>
        <div className="flex flex-col">
          <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-3">
            <Skeleton className="h-9 w-9 rounded-full" /><Skeleton className="h-4 w-40 rounded" />
          </div>
          <div className="flex-1 space-y-4 p-5">
            <Skeleton className="h-12 w-3/5 rounded-2xl" />
            <Skeleton className="ml-auto h-10 w-2/5 rounded-2xl" />
            <Skeleton className="h-16 w-1/2 rounded-2xl" />
            <Skeleton className="ml-auto h-10 w-1/3 rounded-2xl" />
          </div>
          <div className="border-t border-slate-100 dark:border-slate-800 p-3"><Skeleton className="h-11 w-full rounded-full" /></div>
        </div>
      </div>
    </Frame>
  );
}

/** A profile card beside a form card (Settings, import, target hours, what-if). */
export function FormLoading() {
  return (
    <Frame>
      <Heading />
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <div className={`${CARD} overflow-hidden lg:col-span-1`}>
          <Skeleton className="h-16 w-full rounded-none" />
          <div className="space-y-3 p-5">
            <Skeleton className="-mt-12 h-24 w-24 rounded-full border-4 border-white dark:border-slate-900" />
            <Skeleton className="h-4 w-40 rounded" /><Skeleton className="h-3 w-52 rounded" />
            <Skeleton className="h-3 w-full rounded" /><Skeleton className="h-3 w-full rounded" />
          </div>
        </div>
        <div className={`${CARD} space-y-5 p-6 lg:col-span-2`}>
          <div className="flex items-center gap-3"><Skeleton className="h-10 w-10 rounded-xl" /><div className="space-y-2"><Skeleton className="h-4 w-48 rounded" /><Skeleton className="h-3 w-64 rounded" /></div></div>
          {[1, 2, 3].map((i) => <div key={i} className="space-y-2"><Skeleton className="h-3 w-32 rounded" /><Skeleton className="h-11 w-full rounded-xl" /></div>)}
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      </div>
    </Frame>
  );
}

/** A row of figure tiles, then a table. */
export function StatsTableLoading({ tiles = 4 }: { tiles?: number }) {
  return (
    <Frame>
      <Heading withAction />
      <div className={`grid grid-cols-2 gap-4 ${tiles === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>
        {Array.from({ length: tiles }, (_, i) => (
          <div key={i} className={`${CARD} space-y-2 p-5`}>
            <Skeleton className="h-3 w-24 rounded" /><Skeleton className="h-8 w-20 rounded" /><Skeleton className="h-3 w-32 rounded" />
          </div>
        ))}
      </div>
      <Filters />
      <div className={`${CARD} divide-y divide-slate-100 dark:divide-slate-800`}>
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 p-4">
            <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
            <Skeleton className="h-3.5 w-1/4 rounded" /><Skeleton className="h-3.5 flex-1 rounded" /><Skeleton className="h-6 w-20 rounded-full" />
          </div>
        ))}
      </div>
    </Frame>
  );
}

/** A large map with a list of places beside it. */
export function MapLoading() {
  return (
    <Frame>
      <Heading />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
        <Skeleton className="h-[480px] w-full rounded-2xl" />
        <div className={`${CARD} divide-y divide-slate-100 dark:divide-slate-800`}>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-2 p-4"><Skeleton className="h-3.5 w-2/3 rounded" /><Skeleton className="h-3 w-1/2 rounded" /></div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

/** A month calendar grid with a side list. */
export function CalendarLoading() {
  return (
    <Frame>
      <Heading withAction />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
        <div className={`${CARD} p-5`}>
          <div className="mb-4 flex items-center justify-between"><Skeleton className="h-5 w-36 rounded" /><Skeleton className="h-8 w-24 rounded-lg" /></div>
          <div className="grid grid-cols-7 gap-2">
            {Array.from({ length: 35 }, (_, i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
          </div>
        </div>
        <div className={`${CARD} divide-y divide-slate-100 dark:divide-slate-800`}>
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="space-y-2 p-4"><Skeleton className="h-3.5 w-1/2 rounded" /><Skeleton className="h-3 w-2/3 rounded" /></div>
          ))}
        </div>
      </div>
    </Frame>
  );
}
