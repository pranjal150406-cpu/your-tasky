// Personal mode: reminders on your own tasks (see "Reminders" in supabase/schema.sql). The database keeps them and
// makes the bell's notification when one goes off; these are just the calls. When they change (here or on another
// device), your open apps hear it through the channel in services/teamTasks.ts ('reminders_changed').
import type { Reminder, ReminderWhen } from '../types';
import { supabase } from './supabase';
import { fail as teamFail } from './teams';

type Client = NonNullable<typeof supabase>;

/** The database hasn't got reminders yet (schema.sql not run again since they were added). */
export class RemindersMissingError extends Error {
  constructor() {
    super('Reminders aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
    this.name = 'RemindersMissingError';
  }
}

function fail(error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') throw new RemindersMissingError();
  return teamFail(error, client);
}

/** Repeating reminders came later: a database that has reminders but not these says what to run. */
export const REPEAT_MISSING =
  'Repeating reminders aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';

/** …and daily ones later still. */
export const DAILY_MISSING =
  'Daily reminders aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.';

function failFor(when: ReminderWhen, error: { message: string; code?: string }, client: Client): never {
  if (error.code === 'PGRST202' || error.code === '42883') {
    if ('daily' in when) throw new Error(DAILY_MISSING);
    if ('every' in when) throw new Error(REPEAT_MISSING);
  }
  return fail(error, client);
}

interface ReminderRow {
  id: string;
  task_id: string;
  remind_at: string | null;
  before_due: number | null;
  fires_at: string | null;
  created_at: string;
  /** Missing until schema.sql is run again for repeating reminders. */
  repeat_every?: number | null;
  repeat_until?: string | null;
  /** Missing until it's run again for daily ones. ("08:00:00") */
  daily_at?: string | null;
  daily_days?: number[] | null;
  zone?: string | null;
  repeat_from?: string | null;
}

// Postgres sends "2026-12-21T06:00:00.123456+00:00"; the app compares times as ISO strings, so normalise.
const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

const fromRow = (r: ReminderRow): Reminder => ({
  id: r.id,
  taskId: r.task_id,
  at: iso(r.remind_at),
  beforeDue: r.before_due,
  firesAt: iso(r.fires_at),
  every: r.repeat_every ?? null,
  daily: r.daily_at ? { clock: r.daily_at.slice(0, 5), days: r.daily_days ?? [], zone: r.zone ?? '' } : null,
  from: iso(r.repeat_from ?? null),
  until: iso(r.repeat_until ?? null),
  createdAt: new Date(r.created_at).toISOString(),
});

/** The arguments the database takes for "when" (a repeating or daily one only names its own, so the others work with a
 * database from before those). */
const whenArgs = (when: ReminderWhen) =>
  'every' in when
    ? { every_minutes: when.every }
    : 'daily' in when
    ? { at_clock: when.daily.clock, on_days: when.daily.days, in_zone: when.daily.zone }
    : 'at' in when
      ? { at_time: when.at, minutes_before: null }
      : { at_time: null, minutes_before: when.beforeDue };

function cloudReminders(client: Client) {
  return {
    /** All your reminders, the soonest first (ones with no time yet last). */
    async list(): Promise<Reminder[]> {
      const { data, error } = await client.rpc('my_reminders');
      if (error) fail(error, client);
      return ((data ?? []) as ReminderRow[]).map(fromRow);
    },
    /** Adds one to a task (one it has already: nothing changes). Returns its id. */
    async add(taskId: string, when: ReminderWhen): Promise<string> {
      const { data, error } = await client.rpc('add_reminder', { task: taskId, ...whenArgs(when) });
      if (error) failFor(when, error, client);
      return data as string;
    },
    async remove(id: string): Promise<void> {
      const { error } = await client.rpc('remove_reminder', { reminder: id });
      if (error) fail(error, client);
    },
    /** "Add to all my tasks": returns how many tasks got it. */
    async addToAll(when: ReminderWhen): Promise<number> {
      const { data, error } = await client.rpc('apply_reminder_to_all', whenArgs(when));
      if (error) failFor(when, error, client);
      return Number(data) || 0;
    },
    /** A reminder that went off (its notification) goes off again in `minutes`. Returns when. */
    async snooze(notificationId: string, minutes: number): Promise<string> {
      const { data, error } = await client.rpc('snooze_reminder', { notification: notificationId, minutes });
      if (error) fail(error, client);
      return new Date(data as string).toISOString();
    },
    /**
     * Stop, on a repeating reminder's box: the task's repeating reminders go. `daily`: only its daily ones, or only the
     * others (null: all of them, which a database from before daily ones knows too). Returns how many stopped.
     */
    async stopRepeating(taskId: string, daily: boolean | null): Promise<number> {
      const { data, error } = await client.rpc('stop_repeating_reminders', { task: taskId, ...(daily === null ? {} : { daily }) });
      if (error) failFor({ every: 0 }, error, client);
      return Number(data) || 0;
    },
  };
}

export type ReminderService = ReturnType<typeof cloudReminders>;

/** Reminders need the database (there are none with the local, no-keys version of the app). */
export const reminderService: ReminderService | null = supabase ? cloudReminders(supabase) : null;
