'use client';

import { useEffect, useState } from 'react';
import Drawer from '@/src/components/ui/Drawer';
import Button from '@/src/components/ui/Button';
import Alert from '@/src/components/ui/Alert';
import { Badge } from '@/src/components/ui/Badge';
import { getSignedDocumentUrl } from '@/src/services/storage';
import { addDocumentFeedback, getAdviseeDetail, type AdviseeDetail } from '@/src/services/advisorDashboard';

const STATE_BADGE = { approved: 'verified', for_review: 'pending', rejected: 'rejected', pending: 'inactive', locked: 'inactive' } as const;
const STATE_TEXT = { approved: 'Approved', for_review: 'Waiting for review', rejected: 'Rejected', pending: 'Not submitted', locked: 'Locked' } as const;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' }) : '—');

/** Read-only profile and logs of one advisee. The Advisor can leave feedback on a document but never change its status. */
export default function AdviseeDetailDrawer({ studentId, onClose, onMessage }: {
  studentId: string | null; onClose: () => void; onMessage: (studentId: string, name: string) => void;
}) {
  const [detail, setDetail] = useState<AdviseeDetail | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');

  async function load(id: string) {
    const result = await getAdviseeDetail(id);
    if (result.error) { setError(result.error.message); return; }
    setDetail(result.data);
  }

  useEffect(() => {
    setDetail(null); setError(''); setNotice(''); setDrafts({});
    if (studentId) load(studentId);
  }, [studentId]);

  async function openDocument(path: string | null) {
    if (!path) return;
    setError('');
    const result = await getSignedDocumentUrl(path, 60);
    if (result.error) { setError(result.error.message); return; }
    window.open(result.data!.signedUrl, '_blank', 'noopener,noreferrer');
  }

  async function saveFeedback(reportId: string) {
    setBusy(reportId); setError(''); setNotice('');
    const result = await addDocumentFeedback(reportId, drafts[reportId] ?? '');
    setBusy('');
    if (result.error) { setError(result.error.message); return; }
    setNotice('Feedback saved. The student was notified.');
    setDrafts(d => ({ ...d, [reportId]: '' }));
    if (studentId) load(studentId);
  }

  return (
    <Drawer title={detail ? detail.full_name : 'Advisee'} open={!!studentId} onClose={onClose}>
      {error && <div className="mb-3"><Alert type="error" message={error} /></div>}
      {notice && <div className="mb-3"><Alert type="success" message={notice} /></div>}
      {!detail ? (
        !error && <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-6">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {detail.student_number} · {detail.course}{detail.section ? ` · ${detail.section}` : ''}
            </p>
            <Button size="sm" onClick={() => onMessage(detail.student_id, detail.full_name)}>Message</Button>
          </div>

          <section aria-label="Pre-deployment documents">
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">Pre-deployment documents</h3>
            <ul className="space-y-3">
              {detail.documents.map(doc => (
                <li key={doc.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{doc.name}</p>
                    <Badge status={STATE_BADGE[doc.state]}>{STATE_TEXT[doc.state]}</Badge>
                  </div>
                  {doc.remarks && <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300"><span className="font-semibold">Coordinator remarks:</span> {doc.remarks}</p>}
                  {doc.advisor_feedback && <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300"><span className="font-semibold">Your feedback:</span> {doc.advisor_feedback}</p>}
                  {doc.report_id && (
                    <div className="mt-2 space-y-2">
                      {doc.file_path && !doc.file_path.startsWith('http') && (
                        <button type="button" onClick={() => openDocument(doc.file_path)} className="text-xs font-semibold text-[var(--cdm-green)] hover:underline">View document</button>
                      )}
                      <textarea
                        aria-label={`Feedback on ${doc.name}`} rows={2} maxLength={2000} placeholder="Leave feedback for the student…"
                        value={drafts[doc.report_id] ?? ''} onChange={e => setDrafts(d => ({ ...d, [doc.report_id!]: e.target.value }))}
                        className="w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:ring-2 focus:ring-[var(--cdm-green)] dark:bg-slate-900 dark:border-slate-700"
                      />
                      <Button size="sm" variant="ghost" loading={busy === doc.report_id} disabled={!(drafts[doc.report_id] ?? '').trim()} onClick={() => saveFeedback(doc.report_id!)}>
                        Save feedback
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Weekly Journals">
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">Weekly Journals</h3>
            {detail.journals.length === 0 ? (
              <p className="text-sm text-slate-500">No journals submitted yet.</p>
            ) : (
              <ul className="space-y-3">
                {detail.journals.map(j => (
                  <li key={j.report_id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {j.submitted_at ? new Date(j.submitted_at).toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' }) : 'Weekly Journal'}
                      </p>
                      <Badge status={j.decision === 'approved' ? 'verified' : j.decision === 'returned' ? 'rejected' : 'pending'}>
                        {j.decision === 'approved' ? 'Approved' : j.decision === 'returned' ? 'Returned' : 'Awaiting Supervisor'}
                      </Badge>
                    </div>
                    {j.supervisor_feedback && <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300"><span className="font-semibold">Supervisor feedback:</span> {j.supervisor_feedback}</p>}
                    {j.file_path && !j.file_path.startsWith('http') && (
                      <button type="button" onClick={() => openDocument(j.file_path)} className="mt-2 text-xs font-semibold text-[var(--cdm-green)] hover:underline">View journal</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Recent attendance">
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">Recent attendance</h3>
            {detail.attendance.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance logged yet.</p>
            ) : (
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Date</th><th className="font-medium">In</th><th className="font-medium">Out</th><th className="font-medium">Hours</th><th className="font-medium">Status</th></tr></thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detail.attendance.map(a => (
                    <tr key={a.attendance_date + a.time_in}>
                      <td className="py-1.5 tabular-nums">{a.attendance_date}</td>
                      <td className="tabular-nums">{when(a.time_in)}</td>
                      <td className="tabular-nums">{when(a.time_out)}</td>
                      <td className="tabular-nums">{a.verification_status === 'verified' && a.credited_hours != null ? Number(a.credited_hours).toFixed(1) : '—'}</td>
                      <td><Badge status={a.verification_status === 'verified' ? 'verified' : a.verification_status === 'rejected' ? 'rejected' : 'pending'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}
