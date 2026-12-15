'use client';

import { useCallback, useEffect, useState } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import Badge from '@/src/components/ui/Badge';
import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { Users, UserMinus } from '@/src/components/ui/Icons';
import { IconButton } from '@/src/components/ui/IconButton';
import { AdvisorSelect } from '@/src/components/coordinator/AdvisorSelect';
import { STUDENT_REGISTRATION_COURSES } from '@ojt/shared';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';
import {
  assignAdvisor, assignAdvisorBySection, listAdvisorOptions, listAdvisorPrograms, listStudentsForAdvisors, setStudentSection, unassignAdvisor,
  type AdvisorAssignmentRow, type AdvisorOption,
} from '@/src/services/advisors';

const FIELD = 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--cdm-green)]';

export default function CoordinatorAdvisorsPage() {
  const [advisors, setAdvisors] = useState<AdvisorOption[]>([]);
  const [rows, setRows] = useState<AdvisorAssignmentRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [advisorId, setAdvisorId] = useState('');
  const [busy, setBusy] = useState(false);
  const photos = useStudentPhotos(rows.map(r => r.user_id));
  const [programs, setPrograms] = useState<string[]>([]);
  const [bulkCourse, setBulkCourse] = useState<string>('');
  const courses = STUDENT_REGISTRATION_COURSES.filter(c => programs.includes(c));
  const [bulkSection, setBulkSection] = useState('');
  const [bulkOnlyUnassigned, setBulkOnlyUnassigned] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [list, options, granted] = await Promise.all([
      listStudentsForAdvisors(page, pageSize, { search, unassignedOnly }),
      listAdvisorOptions(),
      listAdvisorPrograms(),
    ]);
    setLoading(false);
    if (list.error) { setError(list.error.message); return; }
    if (options.error) { setError(options.error.message); return; }
    if (granted.error) { setError(granted.error.message); return; }
    setPrograms(granted.data!);
    setBulkCourse(prev => granted.data!.includes(prev) ? prev : STUDENT_REGISTRATION_COURSES.find(c => granted.data!.includes(c)) ?? '');
    setRows(list.data!.items);
    setTotal(list.data!.total);
    setAdvisors(options.data!);
  }, [page, pageSize, search, unassignedOnly]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchText]);

  useEffect(() => { load(); }, [load]);

  async function run(action: () => Promise<{ error: { message: string } | null; data: { assigned: number } | null }>, done: (n: number) => string) {
    setBusy(true); setError(''); setNotice('');
    const result = await action();
    setBusy(false);
    if (result.error) { setError(result.error.message); return; }
    setNotice(done(result.data?.assigned ?? 0));
    setSelected(new Set());
    load();
  }

  const toggle = (id: string) => setSelected(prev => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; });
  const allOnPage = rows.length > 0 && rows.every(r => selected.has(r.student_id));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">Advisors</h1>
        <p className="text-sm text-slate-500 mt-0.5">Assign each student a faculty advisor, one by one or a whole section at a time.</p>
      </div>

      {error && <div className="mb-4"><Alert type="error" message={error} /></div>}
      {notice && <div className="mb-4"><Alert type="success" message={notice} /></div>}

      <section aria-label="Advisors" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {advisors.length === 0 && !loading && (
          <p className="text-sm text-slate-500 sm:col-span-3">No active advisors in your department yet. The Super Admin creates advisor accounts.</p>
        )}
        {advisors.map(a => (
          <div key={a.user_id} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
            <p className="font-semibold text-slate-900 truncate">{a.full_name}</p>
            <p className="text-xs text-slate-500 truncate">{a.email}</p>
            <p className="mt-2 text-xs text-slate-600">{a.department} · <span className="font-semibold tabular-nums">{a.advisee_count}</span> advisees</p>
          </div>
        ))}
      </section>

      <section aria-label="Assign a whole section" className="mb-6 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <h2 className="text-sm font-bold text-slate-900">Assign by section</h2>
        <p className="text-xs text-slate-500 mb-3">For example BSIT 4A to Prof. Santos. Sections come from the Section column below.</p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-semibold text-slate-600">Course
            <select className={`${FIELD} mt-1 block`} value={bulkCourse} onChange={e => setBulkCourse(e.target.value)}>
              {courses.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-600">Section
            <input className={`${FIELD} mt-1 block w-28`} value={bulkSection} maxLength={40} onChange={e => setBulkSection(e.target.value)} placeholder="e.g. 4A" />
          </label>
          <label className="text-xs font-semibold text-slate-600">Advisor
            <div className="mt-1 w-60"><AdvisorSelect advisors={advisors} value={advisorId} onChange={setAdvisorId} /></div>
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-600 pb-2">
            <input type="checkbox" checked={bulkOnlyUnassigned} onChange={e => setBulkOnlyUnassigned(e.target.checked)} />
            Only students without an advisor
          </label>
          <Button
            loading={busy}
            disabled={!advisorId || !bulkSection.trim() || !bulkCourse}
            onClick={() => run(() => assignAdvisorBySection(bulkCourse, bulkSection, advisorId, bulkOnlyUnassigned),
              n => `${n} student${n === 1 ? '' : 's'} assigned.`)}
          >
            Assign section
          </Button>
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="search" aria-label="Search students" value={searchText} onChange={e => setSearchText(e.target.value)}
          placeholder="Search by name or student number..." className={`${FIELD} w-full sm:w-80`}
        />
        <label className="flex items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={unassignedOnly} onChange={e => { setUnassignedOnly(e.target.checked); setPage(1); }} />
          Unassigned only
        </label>
        <div className="ml-auto flex items-center gap-2">
          <div className="w-60"><AdvisorSelect aria-label="Advisor for selected students" advisors={advisors} value={advisorId} onChange={setAdvisorId} /></div>
          <Button
            loading={busy} disabled={!advisorId || selected.size === 0}
            onClick={() => run(() => assignAdvisor([...selected], advisorId), n => `${n} student${n === 1 ? '' : 's'} assigned.`)}
          >
            Assign {selected.size || ''} selected
          </Button>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {loading ? (
          <RowsLoading label="Loading students" />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Users className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm">{search || unassignedOnly ? 'No students match your filters.' : 'No active students yet.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-cards w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/50">
                  <th className="w-10 px-5 py-3.5">
                    <input type="checkbox" aria-label="Select all on this page" checked={allOnPage}
                      onChange={() => setSelected(allOnPage ? new Set() : new Set(rows.map(r => r.student_id)))} />
                  </th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Student</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Course</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Section</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Advisor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {rows.map(r => (
                  <tr key={r.student_id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="px-5 py-3"><input type="checkbox" aria-label={`Select ${r.full_name}`} checked={selected.has(r.student_id)} onChange={() => toggle(r.student_id)} /></td>
                    <td data-label="Student" className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={r.full_name} url={r.user_id ? photos[r.user_id] : null} sizeClass="h-9 w-9" textClass="text-sm" tintClass={STUDENT_AVATAR_TINT} />
                        <div>
                          <p className="font-medium text-slate-900">{r.full_name}</p>
                          <p className="text-xs text-slate-500">{r.student_number}</p>
                        </div>
                      </div>
                    </td>
                    <td data-label="Course" className="px-5 py-3 text-slate-700">{r.course}</td>
                    <td data-label="Section" className="px-5 py-3">
                      <input
                        aria-label={`Section for ${r.full_name}`} defaultValue={r.section ?? ''} maxLength={40} placeholder="—"
                        className="w-24 rounded-lg border border-transparent px-2 py-1 text-sm hover:border-slate-200 focus:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] outline-none"
                        onBlur={async e => {
                          const value = e.target.value.trim();
                          if (value === (r.section ?? '')) return;
                          const result = await setStudentSection(r.student_id, value);
                          if (result.error) { setError(result.error.message); e.target.value = r.section ?? ''; }
                          else { setError(''); setRows(prev => prev.map(x => x.student_id === r.student_id ? { ...x, section: value || null } : x)); }
                        }}
                      />
                    </td>
                    <td data-label="Advisor" className="px-5 py-3">
                      {r.advisor_name ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-800">
                          {r.advisor_name}
                          {r.advisor_user_id && (
                            <IconButton tone="danger" label={`Remove advisor from ${r.full_name}`}
                              onClick={async () => {
                                const result = await unassignAdvisor(r.student_id);
                                if (result.error) setError(result.error.message); else { setNotice(`${r.full_name} no longer has an advisor.`); load(); }
                              }}>
                              <UserMinus className="h-4 w-4" aria-hidden="true" />
                            </IconButton>
                          )}
                        </span>
                      ) : <Badge status="pending">Unassigned</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { changePageSize(n); setPage(1); }} /></div>
    </div>
  );
}
