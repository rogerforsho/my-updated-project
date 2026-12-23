/** One width and padding for every Supervisor page, so the left edge does not move between tabs. */
export const SUPERVISOR_PAGE = 'mx-auto max-w-7xl p-4 sm:p-6 lg:p-8 space-y-6 page-fade-in';

/* The landing page's look (SoftForestLanding), shared by every Supervisor page. Theme tokens only, so dark mode follows. */
export const SV_CARD = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_1px_2px_rgba(24,39,29,0.04)]';
export const SV_LINK_CARD = `${SV_CARD} transition-[transform,box-shadow,background-color] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(24,39,29,0.08)]`;
export const SV_BTN = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--cdm-green)] px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[var(--cdm-green-light)] active:scale-[0.98] disabled:opacity-50 cursor-pointer';
export const SV_BTN_OUTLINE = 'inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-2.5 text-xs font-semibold text-[var(--cdm-olive)] transition-colors hover:bg-[var(--surface-muted)] active:scale-[0.98] disabled:opacity-50 cursor-pointer';
export const SV_CHIP = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold';
export const SV_TH = 'px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]';
export const SV_INPUT = 'rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm';
/** Segmented pills (status tabs, period chips): the active one is filled green like the landing's main button. */
export const svPill = (on: boolean) => `rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${on ? 'bg-[var(--cdm-green)] text-white' : 'text-[var(--cdm-olive)] hover:bg-[var(--surface-muted)]'}`;
/** Green link text that stays readable in dark mode (--cdm-green is near-black there). */
export const SV_LINK = 'font-semibold text-[var(--cdm-green)] dark:text-[var(--cdm-olive)]';
