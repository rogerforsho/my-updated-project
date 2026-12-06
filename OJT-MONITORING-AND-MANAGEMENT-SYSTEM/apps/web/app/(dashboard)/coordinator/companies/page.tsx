'use client';

import { RowsLoading } from '@/src/components/ui/RowsLoading';
import { useEffect, useState, useCallback } from 'react';
import dynamic from 'next/dynamic';
import Button from '@/src/components/ui/Button';
import Input from '@/src/components/ui/Input';
import Alert from '@/src/components/ui/Alert';
import Badge from '@/src/components/ui/Badge';
import Modal from '@/src/components/ui/Modal';
import { useConfirm } from '@/src/components/ui/ConfirmDialog';
import { PagerBar, usePageSize } from '@/src/components/ui/ListControls';
import { outOfRangePage } from '@/src/lib/paging';
import { RowMenu } from '@/src/components/ui/RowMenu';
import { Trash2, AlertTriangle, RotateCcw, Search, Filter, Building2 } from '@/src/components/ui/Icons';
import {
  listCompanies, createCompany, updateCompany, setCompanyStatus, deleteCompany,
  type CompanyInput, type CompanyWithSupervisors,
} from '@/src/services/companies';
import CoordinatorSectionNav from '@/src/components/coordinator/CoordinatorSectionNav';

const LocationPickerMap = dynamic(
  () => import('@/src/components/companies/LocationPickerMap'),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-64 bg-slate-100 animate-pulse rounded-xl flex items-center justify-center text-xs text-slate-400">
        Loading OpenStreetMap...
      </div>
    ),
  }
);

const EMPTY_FORM: CompanyInput = {
  company_name: '',
  address: '',
  contact_person: '',
  contact_email: '',
  contact_number: '',
  latitude: null,
  longitude: null,
  geofence_radius_meters: 50,
  geofence_enabled: false,
};

export default function CoordinatorCompaniesPage() {
  const { confirm, dialog: confirmDialog } = useConfirm();
  const [companies, setCompanies] = useState<CompanyWithSupervisors[]>([]);
  const [total, setTotal] = useState(0);
  const [departments, setDepartments] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, changePageSize] = usePageSize();
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'geofence' | 'with-supervisors'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [copiedId, setCopiedId] = useState('');

  async function copyEmail(id: string, email: string) {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? '' : cur)), 1500);
    } catch { setError('Could not copy. Select the email and copy it manually.'); }
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyWithSupervisors | null>(null);
  const [form, setForm] = useState<CompanyInput>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete State
  const [deleteTarget, setDeleteTarget] = useState<CompanyWithSupervisors | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const load = useCallback(async (p: number) => {
    setLoading(true);
    setError('');
    const result = await listCompanies(p, pageSize, { search: debouncedSearch, status: statusFilter });
    if (result.error) { setLoading(false); setError(result.error.message); return; }
    // Acting on the last row of the last page leaves it empty: step back and let the page effect reload.
    const back = outOfRangePage(p, pageSize, result.data!.total);
    if (back) { setPage(back); return; }
    setLoading(false);
    setCompanies(result.data!.companies);
    setTotal(result.data!.total);
    setDepartments(result.data!.departments);
  }, [debouncedSearch, statusFilter, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(searchQuery); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => { load(page); }, [page, load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError('');
    setSuccessMessage('');
    setModalOpen(true);
  }

  function openEdit(company: CompanyWithSupervisors) {
    setEditing(company);
    setForm({
      company_name: company.company_name,
      address: company.address,
      contact_person: company.contact_person,
      contact_email: company.contact_email,
      contact_number: company.contact_number,
      latitude: company.latitude ?? null,
      longitude: company.longitude ?? null,
      geofence_radius_meters: company.geofence_radius_meters ?? 50,
      geofence_enabled: company.geofence_enabled ?? false,
    });
    setFormError('');
    setSuccessMessage('');
    setModalOpen(true);
  }

  async function handleSave() {
    setFormError('');
    setSaving(true);
    const result = editing
      ? await updateCompany(editing.company_id, form)
      : await createCompany(form);
    setSaving(false);
    if (result.error) { setFormError(result.error.message); return; }
    setModalOpen(false);
    setSuccessMessage(editing ? 'Company details updated successfully.' : 'New company added successfully.');
    load(page);
  }

  async function handleToggleStatus(company: CompanyWithSupervisors) {
    setSuccessMessage('');
    const next = company.status === 'active' ? 'inactive' : 'active';
    if (next === 'inactive' && !await confirm({
      title: `Deactivate ${company.company_name}?`,
      message: 'It can no longer be chosen for new placements until it is activated again. Existing placements are not changed.',
      confirmLabel: 'Deactivate', destructive: true,
    })) return;
    const result = await setCompanyStatus(company.company_id, next);
    if (result.error) { setError(result.error.message); return; }
    setSuccessMessage(`Company status updated to ${next}.`);
    load(page);
  }

  async function handleDeleteCompany() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError('');
    const result = await deleteCompany(deleteTarget.company_id);
    setDeleting(false);
    if (result.error) {
      setDeleteError(result.error.message);
      return;
    }
    const name = deleteTarget.company_name;
    setDeleteTarget(null);
    setSuccessMessage(`Company "${name}" was permanently deleted.`);
    load(page);
  }


  const filteredCompanies = companies;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto page-fade-in">
      {confirmDialog}
      <CoordinatorSectionNav section="partners" />
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Partner Companies</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            {total} partner establishment{total !== 1 ? 's' : ''} registered across Colegio de Montalban OJT network
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              load(page);
              window.location.reload();
            }}
            title="Reload table and data"
            className="text-xs text-slate-700 hover:text-slate-900"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Refresh
          </Button>
          <Button size="sm" onClick={openCreate} className="whitespace-nowrap">+ Add Company</Button>
        </div>
      </div>

      {successMessage && (
        <div className="mb-4">
          <Alert type="success" message={successMessage} />
        </div>
      )}

      {error && (
        <div className="mb-4">
          <Alert type="error" message={error} />
        </div>
      )}

      {/* Main Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Global Table Controls Bar */}
        <div className="p-4 border-b border-slate-100 bg-slate-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Quick Search */}
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search companies by name, contact, email..."
              className="w-full pl-9 pr-8 py-1.5 text-xs bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--cdm-green)] focus:border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)] transition-all text-slate-800 placeholder:text-slate-400 shadow-2xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer p-0.5"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Dropdown & Row Counts */}
          <div className="flex items-center gap-2.5 justify-between sm:justify-end">
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1 border border-slate-200 rounded-xl shadow-2xs">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <select
                value={statusFilter}
                onChange={e => { setStatusFilter(e.target.value as typeof statusFilter); setPage(1); }}
                aria-label="Filter companies by status"
                className="text-xs bg-transparent text-slate-700 font-medium focus:outline-none cursor-pointer pr-1"
              >
                <option value="all">All Statuses ({total})</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
                <option value="geofence">GPS Configured</option>
                <option value="with-supervisors">With Supervisors</option>
              </select>
            </div>

            <span className="text-xs text-slate-500 font-medium px-2 py-1 bg-slate-100/70 rounded-lg">
              Showing {filteredCompanies.length} of {total}
            </span>
          </div>
        </div>

        {/* Table Body */}
        {loading ? (
          <RowsLoading label="Loading partner companies" />
        ) : filteredCompanies.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <Building2 className="mb-3 w-9 h-9 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-600">
              {searchQuery || statusFilter !== 'all' ? 'No companies match your filters.' : 'No companies registered yet.'}
            </p>
            {searchQuery || statusFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setStatusFilter('all'); }}
                className="mt-3 text-xs text-[var(--cdm-green)] hover:text-[var(--cdm-green)] font-semibold underline cursor-pointer"
              >
                Clear search & filters
              </button>
            ) : (
              <Button size="sm" onClick={openCreate} className="mt-4">Add First Company</Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/75">
                  <th className="text-left pl-5 pr-8 py-3.5 font-semibold text-slate-700 text-xs">
                    Company & Address
                  </th>
                  <th className="text-left px-4 py-3.5 font-semibold text-slate-700 text-xs">
                    Contact Details
                  </th>
                  <th className="text-left px-3.5 py-3.5 font-semibold text-slate-700 text-xs">
                    Workplace GPS
                  </th>
                  <th className="text-center px-3 py-3.5 font-semibold text-slate-700 text-xs">
                    Supervisors
                  </th>
                  <th className="text-center px-3 py-3.5 font-semibold text-slate-700 text-xs">
                    Status
                  </th>
                  <th className="text-right pr-5 pl-3 py-3.5 font-semibold text-slate-700 text-xs whitespace-nowrap">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCompanies.map(c => (
                  <tr
                    key={c.company_id}
                    className="hover:bg-[var(--cdm-green-light)] transition-colors duration-150"
                  >
                    {/* Company Column with generous right padding */}
                    <td className="pl-5 pr-8 py-3.5 max-w-[280px]">
                      <p className="font-semibold text-slate-900 text-sm leading-snug truncate" title={c.company_name}>
                        {c.company_name}
                        {c.department && <span className="ml-2 align-middle text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{c.department}</span>}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate" title={c.address}>
                        {c.address?.trim() ? c.address : <span className="text-slate-400 italic">No address provided</span>}
                      </p>
                    </td>

                    {/* Contact Person & Email with explicit placeholders */}
                    <td className="px-4 py-3.5 max-w-[220px]">
                      <p className="font-medium text-slate-800 text-xs leading-snug truncate" title={c.contact_person}>
                        {c.contact_person?.trim() ? (
                          c.contact_person
                        ) : (
                          <span className="text-slate-400 italic">Not Assigned</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        {c.contact_email?.trim() ? (
                          <>
                            <span className="truncate" title={c.contact_email}>{c.contact_email}</span>
                            <button
                              type="button"
                              onClick={() => copyEmail(c.company_id, c.contact_email.trim())}
                              aria-label={`Copy email for ${c.company_name}`}
                              className="shrink-0 rounded border border-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-50"
                            >
                              {copiedId === c.company_id ? 'Copied' : 'Copy'}
                            </button>
                          </>
                        ) : (
                          <span className="text-slate-400 font-medium" title="No email provided">—</span>
                        )}
                      </p>
                    </td>

                    {/* Workplace GPS with fallback */}
                    <td className="px-3.5 py-3.5 whitespace-nowrap">
                      {c.geofence_enabled && c.latitude != null && c.longitude != null ? (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                          {c.geofence_radius_meters ?? 50}m
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 font-medium" title="GPS Location not configured">—</span>
                      )}
                    </td>

                    {/* Supervisors with explicit count or dash */}
                    <td className="px-3 py-3.5 text-center whitespace-nowrap">
                      {c.supervisors && c.supervisors.length > 0 ? (
                        <span className="inline-flex items-center justify-center px-2 py-0.5 text-xs font-semibold rounded-md bg-[color-mix(in_srgb,var(--cdm-green)_10%,transparent)] text-[var(--cdm-green)] border border-[color-mix(in_srgb,var(--cdm-green)_30%,transparent)]">
                          {c.supervisors.length} assigned
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 font-medium" title="No supervisors assigned">—</span>
                      )}
                    </td>

                    {/* Status badge */}
                    <td className="px-3 py-3.5 text-center whitespace-nowrap">
                      <Badge status={c.status} />
                    </td>

                    {/* Locked Right-Aligned Action Buttons */}
                    <td className="pr-5 pl-3 py-3.5 whitespace-nowrap text-right">
                      <RowMenu items={[
                        { label: 'Edit', onSelect: () => openEdit(c) },
                        { label: c.status === 'active' ? 'Deactivate' : 'Activate', onSelect: () => handleToggleStatus(c) },
                        { label: 'Delete', destructive: true, onSelect: () => { setDeleteTarget(c); setDeleteError(''); setSuccessMessage(''); } },
                      ]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="p-4 border-t border-slate-100 bg-slate-50/40"><PagerBar page={page} totalPages={totalPages} total={total} setPage={setPage} pageSize={pageSize} setPageSize={(n) => { changePageSize(n); setPage(1); }} /></div>
      </div>

      {/* Create / Edit Modal */}
      <Modal
        title={editing ? 'Edit Company' : 'Add Company'}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          {!editing && departments.length > 1 && (
            <div className="flex flex-col gap-1 w-full">
              <label htmlFor="company-department" className="text-xs font-bold text-slate-700 dark:text-slate-300">Department</label>
              <select
                id="company-department"
                value={form.department ?? ''}
                onChange={e => setForm(f => ({ ...f, department: (e.target.value || undefined) as CompanyInput['department'] }))}
                className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                required
              >
                <option value="">Choose the department…</option>
                {departments.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
              <p className="text-xs text-slate-500">Only Coordinators of this department can see this company.</p>
            </div>
          )}
          <Input label="Company Name" value={form.company_name} onChange={e => setForm(f => ({ ...f, company_name: e.target.value }))} required />
          <Input label="Address" value={form.address} onChange={e => setForm(f => ({ ...f, address: e.target.value }))} required />
          <Input label="Contact Person" value={form.contact_person} onChange={e => setForm(f => ({ ...f, contact_person: e.target.value }))} required />
          <Input label="Contact Email" type="email" value={form.contact_email} onChange={e => setForm(f => ({ ...f, contact_email: e.target.value }))} required />
          <Input label="Contact Number" value={form.contact_number} onChange={e => setForm(f => ({ ...f, contact_number: e.target.value }))} required />

          {/* Workplace GPS Verification Configuration */}
          <div className="pt-3 border-t border-slate-100">
            <label className="flex items-center gap-2 cursor-pointer mb-3">
              <input
                type="checkbox"
                checked={form.geofence_enabled || false}
                onChange={e => setForm(f => ({ ...f, geofence_enabled: e.target.checked }))}
                className="rounded border-slate-300 text-[var(--cdm-green)] focus:ring-[var(--cdm-green)] w-4 h-4"
              />
              <span className="text-sm font-semibold text-slate-800">Enable Workplace GPS Verification for Trainee Attendance</span>
            </label>

            {form.geofence_enabled && (
              <div className="space-y-3">
                <LocationPickerMap
                  latitude={form.latitude}
                  longitude={form.longitude}
                  radiusMeters={form.geofence_radius_meters || 50}
                  initialSearchQuery={form.address}
                  onLocationChange={(lat, lng) => setForm(f => ({ ...f, latitude: lat, longitude: lng }))}
                  onRadiusChange={(radius) => setForm(f => ({ ...f, geofence_radius_meters: radius }))}
                />

                {/* Optional manual coordinate fine-tuning */}
                <details className="text-xs text-slate-500 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                  <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-900">
                    Manual Coordinate Override (Advanced)
                  </summary>
                  <div className="grid grid-cols-2 gap-2 mt-2 pt-2 border-t border-slate-200">
                    <Input
                      label="Latitude"
                      type="number"
                      step="any"
                      placeholder="e.g. 14.731234"
                      value={form.latitude != null ? String(form.latitude) : ''}
                      onChange={e => setForm(f => ({ ...f, latitude: e.target.value === '' ? null : parseFloat(e.target.value) }))}
                      required={form.geofence_enabled}
                    />
                    <Input
                      label="Longitude"
                      type="number"
                      step="any"
                      placeholder="e.g. 121.141234"
                      value={form.longitude != null ? String(form.longitude) : ''}
                      onChange={e => setForm(f => ({ ...f, longitude: e.target.value === '' ? null : parseFloat(e.target.value) }))}
                      required={form.geofence_enabled}
                    />
                  </div>
                </details>
              </div>
            )}
          </div>

          {formError && <Alert type="error" message={formError} />}
          <div className="flex gap-3 pt-3">
            <Button onClick={handleSave} loading={saving} className="flex-1">{editing ? 'Save Changes' : 'Add Company'}</Button>
            <Button variant="ghost" onClick={() => setModalOpen(false)} className="flex-1">Cancel</Button>
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        title="Delete Partner Company"
        open={!!deleteTarget}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3.5 bg-rose-50 border border-rose-100 rounded-xl text-rose-900">
            <div className="p-2 bg-rose-100 rounded-lg text-rose-600 shrink-0">
              <Trash2 className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-semibold">Confirm Establishment Deletion</h4>
              <p className="text-xs text-rose-700 mt-1 leading-relaxed">
                Are you sure you want to permanently delete <strong>{deleteTarget?.company_name}</strong>? This action cannot be undone.
              </p>
            </div>
          </div>

          {deleteError && <Alert type="error" message={deleteError} />}

          <div className="text-xs text-slate-600 bg-amber-50/70 p-3 rounded-xl border border-amber-200/80 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-900">Student Practicum Integrity Safeguard</p>
              <p className="text-amber-800 leading-relaxed">
                Companies linked to past or ongoing student practicum assignments cannot be deleted to preserve academic audit trails. If the partner is simply no longer accepting interns, please use <strong>Deactivate</strong> instead.
              </p>
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <Button
              variant="destructive"
              onClick={handleDeleteCompany}
              loading={deleting}
              className="flex-1"
            >
              Permanently Delete
            </Button>
            <Button
              variant="ghost"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
              className="flex-1"
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

