'use client';

import { useEffect, useState } from 'react';
import { useSearchPaging, SearchBox, PagerBar } from '@/src/components/ui/ListControls';
import Alert from '@/src/components/ui/Alert';
import { Badge } from '@/src/components/ui/Badge';
import Button from '@/src/components/ui/Button';
import { Download, ChevronDown, FileSpreadsheet, FileText } from '@/src/components/ui/Icons';
import { toCsv } from '@/src/lib/csv';
import { listSubmittedEvaluations, type SubmittedEvaluationForCoordinator } from '@/src/services/evaluations';
import { isTraineeFormScores } from '@ojt/shared';
import CoordinatorSectionNav from '@/src/components/coordinator/CoordinatorSectionNav';

const MAX_ZIP = 50;

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export default function CoordinatorSupervisorEvaluationsPage() {
  const [rows, setRows] = useState<SubmittedEvaluationForCoordinator[]>([]);
  const list = useSearchPaging(rows, (r) => `${r.students.users.full_name} ${r.students.student_number} ${r.students.course} ${r.supervisors?.users.full_name ?? ''}`);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const withForm = list.filtered.filter((r) => isTraineeFormScores(r.rubric_scores));

  function downloadCsv() {
    setMenu(false); setNotice('');
    const csv = toCsv(
      ['Student number', 'Name', 'Program', 'Supervisor', 'Evaluation type', 'Date', 'Score (%)', 'Feedback'],
      list.filtered.map((r) => [r.students.student_number, r.students.users.full_name, r.students.course, r.supervisors?.users.full_name ?? '', r.evaluation_type, r.evaluation_date, r.performance_score ?? '', r.feedback ?? '']),
    );
    saveBlob(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }), 'supervisor-evaluations.csv');
  }

  async function downloadZip() {
    setMenu(false); setNotice(''); setError('');
    const picked = withForm.slice(0, MAX_ZIP);
    if (!picked.length) { setError('None of the listed evaluations has a printable form.'); return; }
    setExporting(true);
    try {
      const res = await fetch('/api/coordinator/evaluations/pack', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluation_ids: picked.map((r) => r.evaluation_id) }),
      });
      if (!res.ok) { setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not build the ZIP.'); return; }
      saveBlob(await res.blob(), 'supervisor-evaluations.zip');
      setNotice(withForm.length > MAX_ZIP ? `The ZIP has the first ${MAX_ZIP} of ${withForm.length} forms. Narrow the search to get the rest.` : `Downloaded ${picked.length} form${picked.length === 1 ? '' : 's'}.`);
    } catch { setError('Could not build the ZIP.'); } finally { setExporting(false); }
  }

  useEffect(() => {
    listSubmittedEvaluations().then(result => {
      setLoading(false);
      if (result.error) setError(result.error.message);
      else setRows(result.data ?? []);
    });
  }, []);

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl mx-auto page-fade-in">
      <CoordinatorSectionNav section="evaluations" />
      <div>
        <p className="text-xs font-black st text-[var(--cdm-green)]">Academic review</p>
        <h1 className="text-2xl font-bold text-slate-900">Supervisor evaluations</h1>
        <p className="text-sm text-slate-500 mt-1">Evaluations submitted by Supervisors for students in your department.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SearchBox value={list.search} onChange={list.setSearch} placeholder="Search student, ID, course or supervisor..." />
        <div className="relative">
          <Button variant="outline" size="sm" loading={exporting} disabled={list.filtered.length === 0} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((o) => !o)}>
            <Download className="h-4 w-4" aria-hidden="true" /> Download <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} aria-hidden="true" />
              <div role="menu" className="absolute right-0 z-20 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg">
                <button role="menuitem" type="button" onClick={downloadCsv} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-slate-700 hover:bg-slate-50">
                  <FileSpreadsheet className="h-4 w-4 text-[var(--cdm-green)]" aria-hidden="true" /> Spreadsheet (.csv)
                </button>
                <button role="menuitem" type="button" onClick={downloadZip} disabled={withForm.length === 0} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  <FileText className="h-4 w-4 text-[var(--cdm-green)]" aria-hidden="true" /> All forms (.zip of PDFs)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      {error && <Alert type="error" message={error} />}
      {notice && <Alert type="success" message={notice} />}
      {loading ? <p className="py-16 text-center text-sm text-slate-500">Loading evaluations…</p> : rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No Supervisor evaluations have been submitted.</div>
      ) : list.visible.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">No evaluations match your search.</div>
      ) : list.visible.map(row => (
        <article key={row.evaluation_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900">{row.students.users.full_name}</h2>
              <p className="text-xs text-slate-500">{row.students.student_number} · {row.students.course} · {row.evaluation_type} evaluation · {row.evaluation_date}</p>
              <p className="text-xs text-slate-500">Supervisor: {row.supervisors?.users.full_name ?? 'Unknown'}</p>
            </div>
            <Badge className="bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">{row.performance_score ?? 'Not scored'}%</Badge>
          </div>
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{row.feedback || 'No feedback provided.'}</p>
          {isTraineeFormScores(row.rubric_scores) ? (
            <a href={`/api/evaluations/${row.evaluation_id}/pdf?type=trainee`} download className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[var(--cdm-green)] hover:bg-slate-50">
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Form (PDF)
            </a>
          ) : (
            <span title="Recorded before the new form, so there is no form to print." className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-200 px-2.5 py-1.5 text-xs text-slate-400">
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> No form data
            </span>
          )}
        </article>
      ))}
      <PagerBar {...list.pager} />
    </div>
  );
}
