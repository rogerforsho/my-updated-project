import { Badge } from '@/src/components/ui/Badge';
import type { RequirementState } from '@ojt/shared';

const SHORT: Record<string, string> = { resume: 'Resume', placement: 'Placement', endorsement: 'Endorsement', waiver: 'Waiver' };
const VARIANT: Record<RequirementState, string> = {
  approved: 'verified', for_review: 'pending', rejected: 'rejected', pending: 'inactive', locked: 'inactive',
};
const STATE_TEXT: Record<RequirementState, string> = {
  approved: 'Approved', for_review: 'Waiting for review', rejected: 'Rejected', pending: 'Not submitted', locked: 'Locked until the earlier step is approved',
};

/** The four pre-deployment documents as compact status pills (ADR 0012). */
export default function DocPills({ docs }: { docs: { id: string; name: string; state: RequirementState }[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Pre-deployment documents">
      {docs.map(doc => (
        <li key={doc.id} title={`${doc.name}: ${STATE_TEXT[doc.state]}`}>
          <Badge status={VARIANT[doc.state]}>
            {SHORT[doc.id] ?? doc.name}
            <span className="sr-only">: {STATE_TEXT[doc.state]}</span>
          </Badge>
        </li>
      ))}
    </ul>
  );
}
