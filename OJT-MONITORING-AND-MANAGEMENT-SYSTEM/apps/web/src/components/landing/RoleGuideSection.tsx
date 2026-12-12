'use client';

// "How each role works" section of the landing page: tabs in the owner's order, one role at a time.
import { useState } from 'react';
import { roleGuides } from './roleGuides';

const card = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)]';
const eyebrow = 'text-xs font-bold uppercase tracking-wide text-[var(--cdm-olive)]';

const List = ({ items, mark, tone }: { items: string[]; mark: string; tone?: string }) => <ul className="space-y-2">{items.map((t) => <li key={t} className="flex gap-2 text-sm leading-6"><span aria-hidden className={`mt-0.5 font-bold ${tone ?? 'text-[var(--cdm-olive)]'}`}>{mark}</span>{t}</li>)}</ul>;
const Steps = ({ items, dot }: { items: string[]; dot: string }) => <ol className="relative space-y-5 border-l-2 border-[var(--line)] pl-6">{items.map((t, i) => <li key={t} className="relative text-sm leading-6"><span className={`absolute -left-[37px] grid h-7 w-7 place-items-center rounded-full text-xs font-bold ${dot}`}>{i + 1}</span>{t}</li>)}</ol>;

export default function RoleGuideSection() {
  const [i, setI] = useState(0);
  const [tl, setTl] = useState(false);
  const base = roleGuides[i];
  const on = tl && !!base.tl; // roles without Taglish copy stay English
  const r = on ? { ...base, ...base.tl } : base;
  const L = on
    ? { by: 'Ginawa ang account ng', how: '1 · Paano ginagawa ang account mo', work: '2 · Paano ka gumagana', can: 'Pwede mo', cannot: 'Hindi mo pwede' }
    : { by: 'Account created by', how: '1 · How your account is created', work: '2 · How you work', can: 'You can', cannot: 'You cannot' };
  return <section id="start" className="scroll-mt-6 border-b border-[var(--line)] bg-[var(--surface-muted)] py-14 sm:py-16">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
      <p className={eyebrow}>How the system works for you</p>
      <h2 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">Five roles. One practicum.</h2>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--text-muted)]">See how each account is created and what each person does day to day.</p>
      <div role="tablist" aria-label="Choose your role" className="mt-8 flex flex-wrap gap-2">{roleGuides.map((g, n) => <button key={g.key} role="tab" aria-selected={i === n} onClick={() => setI(n)} className={`rounded-full border px-4 py-2 text-sm font-semibold ${i === n ? 'border-[#1f1d19] bg-[#1f1d19] text-white' : 'border-[var(--line)] bg-[var(--surface)]'}`}>{n + 1}. {g.name}</button>)}</div>
      {base.tl && <div role="group" aria-label="Language" className="mt-3 flex gap-2">{[['English', false], ['Taglish', true]].map(([label, v]) => <button key={label as string} aria-pressed={tl === v} onClick={() => setTl(v as boolean)} className={`rounded-full border px-3 py-1 text-xs font-semibold ${tl === v ? 'border-[var(--cdm-olive)] bg-[var(--cdm-olive)] text-white' : 'border-[var(--line)] bg-[var(--surface)]'}`}>{label as string}</button>)}</div>}
      <div lang={on ? 'tl' : undefined} className={`${card} mt-5 grid overflow-hidden lg:grid-cols-[0.8fr_1.2fr]`} aria-live="polite">
        <div className="bg-[#1f1d19] p-7 text-white sm:p-9">
          <p className="text-xs font-bold uppercase tracking-wide text-white/70">{r.where}</p>
          <h3 className="mt-3 text-3xl font-extrabold">{r.name}</h3>
          <p className="mt-2 text-lg text-white/70">{r.tagline}</p>
          <div className="mt-8 rounded-xl bg-white/10 p-4"><p className="text-xs font-bold uppercase tracking-wide text-white/70">{L.by}</p><p className="mt-1 text-lg font-bold">{r.createdBy}</p></div>
          <p className="mt-6 text-sm text-white/70">{r.link}</p>
        </div>
        <div className="grid min-w-0 gap-8 p-7 sm:p-9">
          <section><h4 className={eyebrow}>{L.how}</h4><div className="mt-4"><Steps items={r.how} dot="bg-[#1f1d19] text-white" /></div></section>
          <section><h4 className={eyebrow}>{L.work}</h4><div className="mt-4"><Steps items={r.day} dot="bg-[#1f1d19] text-white" /></div></section>
          <section className="grid gap-4 sm:grid-cols-2"><div className="rounded-xl bg-[#F4EFE2] p-4"><h4 className={eyebrow}>{L.can}</h4><div className="mt-3"><List items={r.can} mark="✓" /></div></div><div className="rounded-xl border border-[var(--line)] p-4"><h4 className={eyebrow}>{L.cannot}</h4><div className="mt-3"><List items={r.cannot} mark="✕" tone="text-[var(--text-muted)]" /></div></div></section>
        </div>
      </div>
    </div>
  </section>;
}
