'use client';

import { useMemo } from 'react';
import { SearchableSelect } from '@/src/components/ui/SearchableSelect';

interface Advisor { user_id: string; full_name: string; department: string }

/** Searchable advisor picker (replaces the plain <select> of "Name (ICS)"). */
export function AdvisorSelect({ advisors, value, onChange, placeholder = 'Choose an advisor', clearable, 'aria-label': ariaLabel }: {
  advisors: Advisor[]; value: string; onChange: (userId: string) => void; placeholder?: string; clearable?: boolean; 'aria-label'?: string;
}) {
  const options = useMemo(() => advisors.map((a) => ({ value: a.user_id, label: a.full_name, sublabel: a.department })), [advisors]);
  return (
    <SearchableSelect aria-label={ariaLabel ?? placeholder} options={options} value={value} onChange={onChange}
      placeholder={placeholder} searchPlaceholder="Search advisors…" clearable={clearable} emptyText="No advisors match." />
  );
}
