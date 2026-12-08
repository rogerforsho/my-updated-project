import * as Notifications from 'expo-notifications';
import {
  getAttendanceDate, nonWorkingDatesFor, planAttendanceReminders, planWeeklyJournalReminder, WEEKLY_JOURNAL_TYPE,
  type DbAttendance, type DbPracticumSchedule, type NonWorkingDayRow,
} from '@ojt/shared';
import { supabase } from './supabase';

const CHANNEL = 'attendance-reminders';
const JOURNAL_CHANNEL = 'journal-reminders';
// Fixed id so an attendance re-plan can leave the journal reminder alone and a refresh can replace it.
const JOURNAL_ID = 'weekly-journal-reminder';
const DAYS_AHEAD = 7;

// Reminders also show while the app is open, so a student sitting in the app still sees them.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
  }),
});

// Refreshes run one at a time: two overlapping cancel-then-schedule passes would leave duplicates.
let queue: Promise<void> = Promise.resolve();

export function cancelAttendanceReminders(): Promise<void> {
  return Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
}

async function holidays(schedule: DbPracticumSchedule, online: boolean): Promise<Set<string>> {
  if (!online) return new Set(); // shortcut: offline re-plans ignore holidays, so one may remind on a day off until the next online open
  const to = getAttendanceDate(new Date(Date.now() + (DAYS_AHEAD + 1) * 86_400_000));
  const { data, error } = await supabase.from('non_working_days').select('day_date, scope, department, company_id')
    .gte('day_date', getAttendanceDate()).lte('day_date', to);
  if (error) return new Set();
  // shortcut: department-scoped days are skipped (the student's department is not cached on the phone).
  return nonWorkingDatesFor((data ?? []) as NonWorkingDayRow[], null, schedule.company_id ? [schedule.company_id] : []);
}

async function replan(schedule: DbPracticumSchedule, todayRecord: DbAttendance | null, online: boolean) {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return;

  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Attendance reminders', importance: Notifications.AndroidImportance.HIGH,
  });
  const reminders = planAttendanceReminders({
    schedule, todayRecord, nonWorkingDates: await holidays(schedule, online), days: DAYS_AHEAD,
  });
  // Not cancel-all: that would also drop the Weekly Journal reminder.
  const held = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of held) {
    if (n.identifier !== JOURNAL_ID) await Notifications.cancelScheduledNotificationAsync(n.identifier);
  }
  for (const r of reminders) {
    await Notifications.scheduleNotificationAsync({
      content: { title: r.title, body: r.body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL },
    });
  }
}

async function replanJournal() {
  let perm = await Notifications.getPermissionsAsync();
  if (!perm.granted && perm.canAskAgain) perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) return;

  // Offline or a failed read counts as "nothing submitted": at worst one extra reminder.
  const { data } = await supabase.from('reports').select('submission_date').eq('report_type', WEEKLY_JOURNAL_TYPE);
  const reminder = planWeeklyJournalReminder({ submittedDates: (data ?? []).map((r: { submission_date: string }) => r.submission_date) });

  await Notifications.cancelScheduledNotificationAsync(JOURNAL_ID).catch(() => {});
  if (!reminder) return;
  await Notifications.setNotificationChannelAsync(JOURNAL_CHANNEL, {
    name: 'Weekly Journal reminders', importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.scheduleNotificationAsync({
    identifier: JOURNAL_ID,
    content: { title: reminder.title, body: reminder.body },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: reminder.at, channelId: JOURNAL_CHANNEL },
  });
}

/**
 * Holds one "submit your Weekly Journal" reminder for the next Friday 3 PM (Manila) with no journal yet.
 * Call on open and after a journal is submitted. Never throws.
 * shortcut: only the next reminder is held, so a phone not opened for weeks gets one, then none until the next open.
 */
export function refreshWeeklyJournalReminder(): Promise<void> {
  queue = queue.then(replanJournal).catch(() => {});
  return queue;
}

/** Re-plans the phone's time-in / late / time-out reminders. Never throws: a reminder must not break attendance. */
export function refreshAttendanceReminders(schedule: DbPracticumSchedule, todayRecord: DbAttendance | null, online: boolean): Promise<void> {
  queue = queue.then(() => replan(schedule, todayRecord, online)).catch(() => {});
  return queue;
}
