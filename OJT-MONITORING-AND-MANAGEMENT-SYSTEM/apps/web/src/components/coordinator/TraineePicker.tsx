'use client';

import { useMemo } from 'react';
import { GATEWAY_DOCUMENT_SPECS } from '@ojt/shared';
import type { StudentAssignmentOption } from '@/src/services/assignments';
import { SearchableSelect, type SelectOption, type SelectTab } from '@/src/components/ui/SearchableSelect';
import { Check } from '@/src/components/ui/Icons';
import Avatar from '@/src/components/Avatar';
import { STUDENT_AVATAR_TINT, useStudentPhotos } from '@/src/components/supervisor/studentPhotos';

interface TraineeOption extends SelectOption { s: StudentAssignmentOption }

const rank = (s: StudentAssignmentOption) => (s.has_active_assignment ? 2 : s.is_gateway_cleared ? 0 : 1);

const TABS: SelectTab<TraineeOption>[] = [
  { id: 'ready', label: 'Ready', match: (o) => o.s.is_gateway_cleared && !o.s.has_active_assignment },
  { id: 'incomplete', label: 'Incomplete', match: (o) => !o.s.is_gateway_cleared && !o.s.has_active_assignment },
  { id: 'all', label: 'All', match: () => true },
];

const PILL = 'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold';

function StatusPill({ s }: { s: StudentAssignmentOption }) {
  if (s.has_active_assignment) return <span className={`${PILL} border-slate-200 bg-slate-100 text-slate-600`}>Deployed</span>;
  if (s.is_gateway_cleared) return <span className={`${PILL} border-emerald-200 bg-emerald-50 text-emerald-700`}><Check className="h-3 w-3" aria-hidden="true" />Cleared</span>;
  return <span className={`${PILL} border-amber-200 bg-amber-50 text-amber-700`}>{s.gateway_approved_count}/{GATEWAY_DOCUMENT_SPECS.length} Docs</span>;
}

/** Searchable trainee picker for the Deploy modal. Only cleared, undeployed trainees are selectable. */
export function TraineePicker({ students, value, onChange }: {
  students: StudentAssignmentOption[]; value: string; onChange: (studentId: string) => void;
}) {
  const photos = useStudentPhotos(students.map((s) => s.user_id));
  const options = useMemo<TraineeOption[]>(() => [...students].sort((a, b) => rank(a) - rank(b) || a.full_name.localeCompare(b.full_name)).map((s) => ({
    s,
    value: s.student_id,
    label: s.full_name,
    sublabel: `${s.student_number} • ${s.course}`,
    disabled: s.has_active_assignment || !s.is_gateway_cleared,
    disabledReason: s.has_active_assignment
      ? 'Already deployed to a partner establishment.'
      : `Pre-deployment documents incomplete. Missing: ${s.missing_gateway_documents.join(', ') || 'unapproved documents'}.`,
  })), [students]);

  return (
    <SearchableSelect
      aria-label="Trainee"
      options={options}
      value={value}
      onChange={onChange}
      required
      placeholder="Select trainee"
      searchPlaceholder="Search name, student ID or program…"
      tabs={TABS}
      defaultTab="ready"
      emptyText="No trainees match."
      leading={(o) => (
        <Avatar name={o.label} url={photos[o.s.user_id]} sizeClass="h-8 w-8" textClass="text-xs" tintClass={STUDENT_AVATAR_TINT} />
      )}
      trailing={(o) => <StatusPill s={o.s} />}
      footer={({ shown, tab }) => (tab === 'ready' ? `Showing ${shown} eligible trainee${shown === 1 ? '' : 's'}` : `Showing ${shown} trainee${shown === 1 ? '' : 's'}`)}
    />
  );
}
