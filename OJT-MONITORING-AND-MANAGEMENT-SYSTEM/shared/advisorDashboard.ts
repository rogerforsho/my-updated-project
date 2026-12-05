import type { RequirementStep } from './gateway';

/** Working days (Mon-Fri) without a time-in before a deployed student needs the Advisor's attention (ADR 0013). */
export const ADVISOR_INACTIVE_WEEKDAYS = 3;

export type AdviseePhase = 'pre_deployment' | 'deployed' | 'completed';

export interface AdviseeFacts {
  steps: RequirementStep[];
  /** Status of the student's latest assignment, or null when never placed. */
  assignmentStatus: string | null;
  /** Start date (YYYY-MM-DD) of the active assignment. */
  assignmentStart: string | null;
  /** Latest attendance date (YYYY-MM-DD), any status. */
  lastTimeIn: string | null;
  /** Today in Manila (YYYY-MM-DD). */
  today: string;
  /** Verified Credited Hours only (internship_progress.completed_hours). */
  completedHours: number;
  requiredHours: number;
}

export interface AdviseeStatus {
  phase: AdviseePhase;
  percent: number;
  needsAttention: boolean;
  reasons: string[];
  missedWeekdays: number;
}

const DAY = 86_400_000;
const utc = (date: string) => Date.parse(`${date}T00:00:00Z`);

/** Mon-Fri days from `fromInclusive` up to, but not including, `todayExclusive` (today can still be logged). */
export function weekdaysBetween(fromInclusive: string, todayExclusive: string): number {
  let count = 0;
  for (let t = utc(fromInclusive); t < utc(todayExclusive); t += DAY) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

export function classifyAdvisee(f: AdviseeFacts): AdviseeStatus {
  const percent = f.requiredHours > 0 ? Math.min(100, Math.round((f.completedHours / f.requiredHours) * 100)) : 0;
  const phase: AdviseePhase = f.assignmentStatus === 'active' ? 'deployed'
    : f.requiredHours > 0 && f.completedHours >= f.requiredHours ? 'completed' : 'pre_deployment';

  const reasons: string[] = [];
  const rejected = f.steps.filter(step => step.state === 'rejected');
  if (rejected.length) reasons.push(`Rejected: ${rejected.map(step => step.name).join(', ')}`);

  let missedWeekdays = 0;
  if (phase === 'deployed') {
    const start = f.assignmentStart ?? f.today;
    // A time-in from an earlier placement does not count for this one.
    const from = f.lastTimeIn && f.lastTimeIn >= start
      ? new Date(utc(f.lastTimeIn) + DAY).toISOString().slice(0, 10)
      : start;
    missedWeekdays = weekdaysBetween(from, f.today);
    if (missedWeekdays >= ADVISOR_INACTIVE_WEEKDAYS) reasons.push(`No time-in for ${missedWeekdays} working days`);
  }
  return { phase, percent, needsAttention: reasons.length > 0, reasons, missedWeekdays };
}

export const ADVISOR_MESSAGE_TEMPLATES = [
  { id: 'revise-document', label: 'Revise rejected document', text: 'Please revise your rejected document and submit it again. Check the remarks on the document for what to fix.' },
  { id: 'update-log', label: 'Update weekly log', text: 'Please update your weekly OJT log. It is missing entries for this week.' },
  { id: 'submit-waiver', label: 'Submit signed waiver', text: 'Reminder: please submit your signed Parent/Guardian Consent Waiver as soon as possible.' },
  { id: 'check-in', label: 'Check in', text: 'How is your OJT going? Let me know if you need help with anything.' },
] as const;
