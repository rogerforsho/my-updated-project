'use client';

import { useCallback, useEffect, useState } from 'react';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import Modal from '@/src/components/ui/Modal';
import StatCard from '@/src/components/ui/StatCard';
import ProgressBar from '@/src/components/ui/ProgressBar';
import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { Users } from '@/src/components/ui/Icons';
import DocPills from '@/src/components/advisor/DocPills';
import AdviseeDetailDrawer from '@/src/components/advisor/AdviseeDetailDrawer';
import AdvisorChatDrawer from '@/src/components/advisor/AdvisorChatDrawer';
import { ADVISOR_MESSAGE_TEMPLATES } from '@ojt/shared';
import { getAdvisorDashboard, type AdviseeFilter, type AdviseeRow, type AdvisorSummary } from '@/src/services/advisorDashboard';
import { broadcastToAdvisees } from '@/src/services/advisorChat';

const FIELD = 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--cdm-green)] dark:bg-slate-900 dark:border-slate-700';
const NO_SUMMARY: AdvisorSummary = { total: 0, pre_deployment: 0, deployed: 0, needs_attention: 0 };

function lastSeen(date: string | null) {
  if (!date) return 'No time-in yet';
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}

export default function AdvisorDashboardPage() {
  const [summary, setSummary] = useState<AdvisorSummary>(NO_SUMMARY);
  const [sections, setSections] = useState<string[]>([]);
  const [rows, setRows] = useState<AdviseeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AdviseeFilter>('all');
  const [section, setSection] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [chat, setChat] = useState<{ id: string; name: string } | null>(null);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastText, setBroadcastText] = useState('');
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastError, setBroadcastError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const result = await getAdvisorDashboard(page, pageSize, { search, filter, section });
    setLoading(false);
    if (result.error) { setError(result.error.message); return; }
    setError('');
    setSummary(result.data!.summary);
    setSections(result.data!.sections);
    setRows(result.data!.items);
    setTotal(result.data!.total);
  }, [page, pageSize, search, filter, section]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchText.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchText]);
  useEffect(() => { load(); }, [load]);

  const pick = (next: AdviseeFilter) => { setFilter(f => (f === next ? 'all' : next)); setPage(1); };
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  async function sendBroadcast() {
    setBroadcastBusy(true); setBroadcastError('');
    const result = await broadcastToAdvisees(broadcastText);
    setBroadcastBusy(false);
    if (result.error) { setBroadcastError(result.error.message); return; }
    setBroadcastOpen(false); setBroadcastText('');
    setNotice(`Announcement sent to ${result.data!.sent} advisee${result.data!.sent === 1 ? '' : 's'}.`);
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">My Advisees</h1>
          <p className="text-sm text-slate-500 mt-0.5">Track your advisees&apos; documents, OJT hours and attendance, and message them.</p>
        </div>
        <Button onClick={() => { setBroadcastError(''); setBroadcastOpen(true); }} disabled={summary.total === 0}>Announce to all advisees</Button>
      </div>

      {error && <div className="mb-4"><Alert type="error" message={error} /></div>}
      {notice && <div className="mb-4"><Alert type="success" message={notice} /></div>}

      <section aria-label="Advisee snapshot" className="mb-6 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total advisees" value={summary.total} note="Assigned to you" onClick={() => { setFilter('all'); setPage(1); }} active={filter === 'all'} />
        <StatCard label="Pre-deployment" value={summary.pre_deployment} note="Still finishing requirements" onClick={() => pick('pre_deployment')} active={filter === 'pre_deployment'} />
        <StatCard label="Actively deployed" value={summary.deployed} note="Logging OJT hours" onClick={() => pick('deployed')} active={filter === 'deployed'} />
        <StatCard label="Needs attention" value={summary.needs_attention} note="Rejected document or no recent time-in" alert={summary.needs_attention > 0} onClick={() => pick('attention')} active={filter === 'attention'} />
      </section>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input type="search" aria-label="Search advisees" value={searchText} onChange={e => setSearchText(e.target.value)}
          placeholder="Search by name or student number..." className={`${FIELD} w-full sm:w-80`} />
        {sections.length > 0 && (
          <select aria-label="Filter by section" className={FIELD} value={section} onChange={e => { setSection(e.target.value); setPage(1); }}>
            <option value="">All sections</option>
            {sections.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        )}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
        {loading ? (
          <RowsLoading label="Loading advisees" />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Users className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm">{summary.total === 0 ? 'No advisees assigned to you yet. The OJT Coordinator assigns advisees.' : 'No advisees match your filters.'}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-cards w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Student</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Company / Supervisor</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Documents</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">OJT hours</th>
                  <th className="text-left px-5 py-3.5 font-medium text-slate-500">Last time-in</th>
                  <th className="px-5 py-3.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                {rows.map(r => (
                  <tr key={r.student_id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-colors align-top">
                    <td className="px-5 py-4">
                      <p className="font-medium text-slate-900 dark:text-white">{r.full_name}</p>
                      <p className="text-xs text-slate-500">{r.student_number} · {r.course}{r.section ? ` · ${r.section}` : ''}</p>
                      {r.reasons.map(reason => <p key={reason} className="mt-1 text-xs font-semibold text-amber-700 dark:text-amber-400">{reason}</p>)}
                    </td>
                    <td data-label="Company" className="px-5 py-4 text-slate-700 dark:text-slate-200">
                      {r.company_name ? <><p>{r.company_name}</p><p className="text-xs text-slate-500">{r.supervisor_name ?? 'No supervisor'}</p></> : <span className="text-slate-400">Not placed yet</span>}
                    </td>
                    <td data-label="Documents" className="px-5 py-4"><DocPills docs={r.docs} /></td>
                    <td data-label="OJT hours" className="px-5 py-4"><ProgressBar value={r.completed_hours} max={r.required_hours} label={`OJT hours for ${r.full_name}`} /></td>
                    <td data-label="Last time-in" className="px-5 py-4 text-slate-700 dark:text-slate-200">{r.phase === 'deployed' || r.last_time_in ? lastSeen(r.last_time_in) : <span className="text-slate-400">—</span>}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="outline" onClick={() => setDetailId(r.student_id)}>View profile &amp; logs</Button>
                        <Button size="sm" onClick={() => setChat({ id: r.student_id, name: r.full_name })}>Message</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="mt-4"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { changePageSize(n); setPage(1); }} /></div>

      <AdviseeDetailDrawer studentId={detailId} onClose={() => setDetailId(null)} onMessage={(id, name) => { setDetailId(null); setChat({ id, name }); }} />
      <AdvisorChatDrawer studentId={chat?.id ?? null} studentName={chat?.name ?? ''} onClose={() => setChat(null)} />

      <Modal title="Announce to all advisees" open={broadcastOpen} onClose={() => setBroadcastOpen(false)}
        footer={(
          <div className="flex gap-3">
            <Button variant="ghost" onClick={() => setBroadcastOpen(false)} className="flex-1">Cancel</Button>
            <Button onClick={sendBroadcast} loading={broadcastBusy} disabled={!broadcastText.trim()} className="flex-1">
              Send to {summary.total} advisee{summary.total === 1 ? '' : 's'}
            </Button>
          </div>
        )}>
        <p className="mb-3 text-sm text-slate-600 dark:text-slate-300">One message goes to every student assigned to you. They see it in the mobile app.</p>
        <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Quick reminders">
          {ADVISOR_MESSAGE_TEMPLATES.map(t => (
            <button key={t.id} type="button" onClick={() => setBroadcastText(t.text)}
              className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700">
              {t.label}
            </button>
          ))}
        </div>
        <textarea aria-label="Announcement" rows={5} maxLength={4000} value={broadcastText} onChange={e => setBroadcastText(e.target.value)}
          placeholder="e.g. Reminder: submit your signed Waiver by Friday." className={`${FIELD} w-full resize-none`} />
        {broadcastError && <div className="mt-3"><Alert type="error" message={broadcastError} /></div>}
      </Modal>
    </div>
  );
}
