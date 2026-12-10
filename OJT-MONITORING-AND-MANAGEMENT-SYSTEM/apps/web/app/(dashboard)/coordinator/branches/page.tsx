'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { createCompanyBranch, listCompanyBranches, listMapBranches, type MapBranch } from '@/src/services/companies';
import { CompanyPicker } from '@/src/components/ui/CompanyPicker';
import type { DbCompanyBranch } from '@ojt/shared';
import CoordinatorSectionNav from '@/src/components/coordinator/CoordinatorSectionNav';

const LocationPickerMap = dynamic(() => import('@/src/components/companies/LocationPickerMap'), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-xl bg-slate-100" />,
});

const EMPTY_FORM = { branch_name: '', address: '', latitude: null as number | null, longitude: null as number | null, radius: '50' };

export default function BranchesPage() {
  const [companyId, setCompanyId] = useState('');
  const [branches, setBranches] = useState<DbCompanyBranch[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  const [allBranches, setAllBranches] = useState<MapBranch[]>([]);
  const [allLoaded, setAllLoaded] = useState(false); // keeps the empty message from flashing while loading

  useEffect(() => {
    if (companyId) {
      void listCompanyBranches(companyId).then((result) => {
        if (result.data) setBranches(result.data); else setError(result.error?.message ?? 'Could not load branches.');
      });
      return;
    }
    setBranches([]);
    void listMapBranches().then((result) => {
      if (result.data) {
        setAllBranches([...result.data].sort((a, b) => a.company_name.localeCompare(b.company_name) || a.branch_name.localeCompare(b.branch_name)));
        setAllLoaded(true);
      } else setError(result.error?.message ?? 'Could not load branches.');
    });
  }, [companyId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setError(''); setSuccess('');
    if (form.latitude === null || form.longitude === null) { setError('Click the map to place the branch.'); return; }
    setSaving(true);
    const result = await createCompanyBranch({
      company_id: companyId, branch_name: form.branch_name, address: form.address,
      latitude: form.latitude, longitude: form.longitude, geofence_radius_meters: Number(form.radius),
    });
    setSaving(false);
    if (result.error) { setError(result.error.message); return; }
    setForm(EMPTY_FORM);
    const refreshed = await listCompanyBranches(companyId);
    if (refreshed.data) {
      setBranches(refreshed.data);
      setSuccess('Branch added successfully.');
    } else setSuccess('Branch saved. Refresh the page to see it.');
  }

  return <main className="mx-auto max-w-7xl p-6 lg:p-8">
    <CoordinatorSectionNav section="partners" />
    <h1 className="text-2xl font-bold text-slate-900">HTE Branches</h1>
    <p className="mt-1 text-sm text-slate-600">Add verified work locations. Attendance uses the assigned branch geofence.</p>
    {!companyId && !!error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div className="mt-6"><CompanyPicker label="Host Training Establishment" value={companyId} onChange={(id) => { setCompanyId(id); setError(''); setSuccess(''); }} /></div>
    <div className="mt-5 space-y-2">{branches.map((branch) => <div key={branch.branch_id} className="rounded-xl border bg-white p-4">
      <p className="font-semibold text-slate-900">{branch.branch_name}{branch.is_primary ? ' · Primary' : ''}</p>
      <p className="text-sm text-slate-600">{branch.address}</p>
      <p className="text-xs text-slate-500">{branch.latitude}, {branch.longitude} · {branch.geofence_radius_meters} m radius</p>
    </div>)}
    {!companyId && allBranches.map((branch) => <div key={branch.branch_id} className="rounded-xl border bg-white p-4">
      <p className="text-xs font-medium uppercase text-slate-500">{branch.company_name}</p>
      <p className="font-semibold text-slate-900">{branch.branch_name}</p>
      <p className="text-sm text-slate-600">{branch.address}</p>
      <p className="text-xs text-slate-500">{branch.latitude}, {branch.longitude}</p>
    </div>)}
    {!companyId && allLoaded && allBranches.length === 0 &&<p className="text-sm text-slate-600">No branches yet. Pick a company to add one.</p>}</div>
    {!!companyId && <form onSubmit={submit} className="mt-6 rounded-xl border bg-white p-5">
      <h2 className="font-bold text-slate-900">Add verified branch</h2>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <input required maxLength={150} value={form.branch_name} onChange={(e) => setForm({ ...form, branch_name: e.target.value })} placeholder="Branch name" className="rounded-lg border p-2.5" />
        <input required maxLength={500} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street address" className="rounded-lg border p-2.5 sm:col-span-2" />
        <div className="sm:col-span-2">
          <LocationPickerMap
            latitude={form.latitude} longitude={form.longitude} radiusMeters={Number(form.radius) || 50} initialSearchQuery={form.address}
            onLocationChange={(lat, lng) => setForm((f) => ({ ...f, latitude: lat, longitude: lng }))}
            onRadiusChange={(radius) => setForm((f) => ({ ...f, radius: String(radius) }))}
          />
          <p className="mt-1 text-xs text-slate-500">{form.latitude === null || form.longitude === null ? 'Click the map to place the branch.' : `Pinned at ${form.latitude}, ${form.longitude}`}</p>
        </div>
        <input required type="number" min={30} max={50} value={form.radius} onChange={(e) => setForm({ ...form, radius: e.target.value })} aria-label="Geofence radius in meters" className="rounded-lg border p-2.5" />
      </div>
      <button disabled={saving || form.latitude === null || form.longitude === null} className="mt-4 rounded-lg bg-[var(--cdm-green)] px-4 py-2 font-semibold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Add branch'}</button>
      {!!error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!!success && <p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{success}</p>}
    </form>}
  </main>;
}
