export interface WeeklyJournalReminder {
  at: Date;
  title: string;
  body: string;
}

export interface WeeklyJournalReminderInput {
  /** `submission_date` of every Weekly Journal the student has submitted. */
  submittedDates: Iterable<string>;
  now?: Date;
}

/** Friday, 3 PM Manila. shortcut: fixed day, it does not follow the student's work days or holidays. */
export const JOURNAL_REMINDER_WEEKDAY_OFFSET = 4; // days after Monday
export const JOURNAL_REMINDER_HOUR = 15;

const MANILA_OFFSET_MS = 8 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The next Friday 3 PM (Manila) at which the phone should remind the student to submit the Weekly Journal.
 * A week runs Monday to Sunday (Manila). A week that already has a submission, or whose Friday has passed, is skipped.
 */
export function planWeeklyJournalReminder(input: WeeklyJournalReminderInput): WeeklyJournalReminder | null {
  const now = (input.now ?? new Date()).getTime();
  const shifted = now + MANILA_OFFSET_MS; // Manila wall clock read as UTC
  const sinceMonday = (new Date(shifted).getUTCDay() + 6) % 7;
  const monday = Math.floor(shifted / DAY_MS) * DAY_MS - sinceMonday * DAY_MS; // Manila Monday 00:00, shifted
  const submitted = [...input.submittedDates].map((d) => Date.parse(d) + MANILA_OFFSET_MS).filter(Number.isFinite);

  for (let week = 0; week < 2; week++) {
    const start = monday + week * 7 * DAY_MS;
    const at = start + JOURNAL_REMINDER_WEEKDAY_OFFSET * DAY_MS + JOURNAL_REMINDER_HOUR * HOUR_MS - MANILA_OFFSET_MS;
    if (at <= now) continue;
    if (submitted.some((t) => t >= start && t < start + 7 * DAY_MS)) continue;
    return {
      at: new Date(at),
      title: 'Weekly Journal due',
      body: "Submit this week's Weekly Journal so your Supervisor can review it.",
    };
  }
  return null;
}
