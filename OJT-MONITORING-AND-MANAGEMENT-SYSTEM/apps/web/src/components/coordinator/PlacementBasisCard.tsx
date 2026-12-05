'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { getPlacementBasis, type PlacementBasisView } from '@/src/services/assignments';

/**
 * The student's approved Placement Form next to the placement being made. The Coordinator cannot edit the
 * form; a different company or Supervisor needs a written reason, which the server also requires.
 */
export default function PlacementBasisCard({ studentId, companyId, supervisorId, reason, onReason, onSuggestCompany, onSuggestSupervisor }: {
  studentId: string; companyId: string; supervisorId: string;
  reason: string; onReason: (value: string) => void;
  onSuggestCompany: (companyId: string, companyName: string) => void; onSuggestSupervisor: (supervisorId: string) => void;
}) {
  const [view, setView] = useState<PlacementBasisView | null>(null);
  const suggested = useRef({ supervisor: '' });

  useEffect(() => {
    if (!studentId) { setView(null); return; }
    let live = true;
    getPlacementBasis(studentId, companyId || undefined, supervisorId || undefined).then(res => { if (live) setView(res.data); });
    return () => { live = false; };
  }, [studentId, companyId, supervisorId]);

  // Preselect the Supervisor once per company and only into an empty field, so the Coordinator's own choice is never overwritten.
  useEffect(() => {
    if (!view?.details) return;
    if (companyId && !supervisorId && view.supervisors.length === 1 && suggested.current.supervisor !== `${studentId}:${companyId}`) {
      suggested.current.supervisor = `${studentId}:${companyId}`; onSuggestSupervisor(view.supervisors[0].supervisor_id);
    }
  }, [view, studentId, companyId, supervisorId, onSuggestSupervisor]);

  if (!view?.details) return null;
  const d = view.details;
  const noAccount = !!companyId && view.supervisors.length === 0;
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2 text-xs text-slate-700">
      <p className="font-bold text-sky-900 uppercase tracking-wider">From the student&apos;s approved Placement Form</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        <div><dt className="text-slate-500">Company</dt><dd className="font-semibold">{d.company_name}</dd></div>
        <div><dt className="text-slate-500">Address</dt><dd className="font-semibold">{d.address}</dd></div>
        <div><dt className="text-slate-500">Supervisor</dt><dd className="font-semibold">{d.supervisor_name}, {d.position}</dd></div>
        <div><dt className="text-slate-500">Contact</dt><dd className="font-semibold">{d.supervisor_email ?? 'not on this form'}{d.supervisor_number ? ` • ${d.supervisor_number}` : ''}</dd></div>
      </dl>
      {!companyId && view.companies.length > 0 && (
        <p>Registered company that fits the form: {view.companies.map(c => (
          <button key={c.company_id} type="button" onClick={() => onSuggestCompany(c.company_id, c.company_name)} className="ml-1 underline font-semibold">Use {c.company_name}</button>
        ))}</p>
      )}
      {view.supervisors.length > 1 && (
        <p>Several supervisors fit the form. Choose one: {view.supervisors.map(s => `${s.full_name} (${s.email})`).join(', ')}.</p>
      )}
      {noAccount && (
        <p className="text-amber-800">No supervisor account at this company matches the form. <Link href="/coordinator/supervisors" className="underline font-semibold">Invite the supervisor</Link> first, or place the student with another supervisor and give a reason.</p>
      )}
      {view.differences.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 space-y-1.5">
          {view.differences.map(line => <p key={line} className="text-amber-900">{line}</p>)}
          <label className="block font-bold text-amber-900">Reason for placing differently (required, at least 10 characters)</label>
          <textarea value={reason} onChange={e => onReason(e.target.value)} rows={2} maxLength={500}
            className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-2 text-sm text-slate-900" />
        </div>
      )}
    </div>
  );
}
