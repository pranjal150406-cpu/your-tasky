// Reminders (Personal mode): the words and times shown for them. The database keeps them (services/reminders.ts).
import type { AppNotification, Daily, Reminder, ReminderWhen } from '../types';
import { clockTime, dueWhen, formatDateTime } from './dates';
import { clockAhead, dayOfWeek, DAY_MS, fromClock } from './zones';

/** A task can have this many (the database says so too). */
export const REMINDERS_MAX = 10;

/** The quick choices for "Before it’s due", in minutes: "10 min" … "1 day". */
export const QUICK_MINUTES = [10, 30, 60, 180, 1440];

/** A box in the corner is one reminder going off: a repeating one's line comes back with a new time each time. */
export const reminderAlertKey = (n: Pick<AppNotification, 'id' | 'remindFor'>) => `${n.id}@${n.remindFor ?? ''}`;

/** Snooze: how long for, in minutes. The first one is the button's own. */
export const SNOOZE_MINUTES = [10, 30, 60, 180, 1440];

/** "Every …": the quick choices, in minutes, and how often at most and at least (the database says so too). */
export const EVERY_MINUTES = [30, 60, 180, 360, 720];
export const EVERY_MIN = 5;
export const EVERY_MAX = 7 * 1440;

/** The units for a number of your own: minutes, hours or days. */
export const UNITS = [
  { key: 'minutes', label: 'minutes', minutes: 1 },
  { key: 'hours', label: 'hours', minutes: 60 },
  { key: 'days', label: 'days', minutes: 1440 },
] as const;
export type Unit = (typeof UNITS)[number]['key'];
/** "Every …" takes minutes or hours. */
export const EVERY_UNITS = UNITS.filter((u) => u.key !== 'days');

/** Before it's due: 60 days at most. */
export const MAX_MINUTES = 60 * 1440;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A length of time: "10 min", "1 hour", "1 hour 30 min", "2 days". */
export function spanText(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [days ? plural(days, 'day') : '', hours ? plural(hours, 'hour') : '', mins ? `${mins} min` : ''];
  return parts.filter(Boolean).join(' ') || '0 min';
}

/** The days of a daily reminder: 1 Monday … 7 Sunday. */
export const WEEK = [
  { day: 1, short: 'Mon', name: 'Monday' },
  { day: 2, short: 'Tue', name: 'Tuesday' },
  { day: 3, short: 'Wed', name: 'Wednesday' },
  { day: 4, short: 'Thu', name: 'Thursday' },
  { day: 5, short: 'Fri', name: 'Friday' },
  { day: 6, short: 'Sat', name: 'Saturday' },
  { day: 7, short: 'Sun', name: 'Sunday' },
] as const;
export const EVERY_DAY: number[] = WEEK.map((w) => w.day);

/** "Every day", "Every Monday", "Monday to Friday", "Mon, Wed and Fri". */
export function daysText(days: number[]): string {
  const on = WEEK.filter((w) => days.includes(w.day));
  if (on.length === 7) return 'Every day';
  if (on.length === 1) return `Every ${on[0].name}`;
  if (on.length > 2 && on.at(-1)!.day - on[0].day === on.length - 1) return `${on[0].name} to ${on.at(-1)!.name}`;
  return `${on.slice(0, -1).map((w) => w.short).join(', ')} and ${on.at(-1)?.short ?? ''}`;
}

/** "8:00 AM" for "08:00". */
export function clockText(clock: string): string {
  const [h, m] = clock.split(':').map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

/** "Every day at 8:00 AM". Set where the clock shows another time than here (on a journey, say): "…, Kolkata time". */
export function dailyText(d: Daily): string {
  const now = Date.now();
  const away = clockAhead(now, d.zone) !== -new Date(now).getTimezoneOffset() * 60_000;
  return `${daysText(d.days)} at ${clockText(d.clock)}${away ? `, ${d.zone.split('/').pop()!.replaceAll('_', ' ')} time` : ''}`;
}

/** How often: "Every 30 min", "Every hour", "Every 3 hours". */
export function everyText(minutes: number): string {
  if (minutes === 60) return 'Every hour';
  if (minutes === 1440) return 'Every day';
  return `Every ${spanText(minutes)}`;
}

/** How often a reminder that went off comes back, in a sentence: "every hour", "every day", "Monday to Friday". */
export const repeatText = (n: Pick<AppNotification, 'repeatEvery' | 'repeatDays'>): string | null =>
  n.repeatDays ? daysText(n.repeatDays).replace(/^Every/, 'every') : n.repeatEvery ? everyText(n.repeatEvery).toLowerCase() : null;

/** A reminder in a few words: "Today, 9:00 pm", "1 hour before it’s due", "When it’s due", "Every hour", "Every day at 8:00 AM". */
export function reminderText(r: Pick<Reminder, 'at' | 'beforeDue'> & Partial<Pick<Reminder, 'every' | 'daily'>>): string {
  if (r.daily) return dailyText(r.daily);
  if (r.every) return everyText(r.every);
  if (r.at) return formatDateTime(r.at);
  if (!r.beforeDue) return 'When it’s due';
  return `${spanText(r.beforeDue)} before it’s due`;
}

/** The same, for one that's still being picked. */
export const whenText = (when: ReminderWhen) =>
  'every' in when
    ? everyText(when.every)
    : 'daily' in when
    ? dailyText(when.daily)
    : 'at' in when
      ? formatDateTime(when.at)
      : reminderText({ at: null, beforeDue: when.beforeDue });

/** When it goes off (first), for a task that's due at `due` and starts at `start` (ISO or null): null when it can't (no
 * due date yet; a repeating one that would start after it's due). */
export function firesAt(when: ReminderWhen, due: string | null, now = Date.now(), start: string | null = null): string | null {
  if ('every' in when || 'daily' in when) {
    const first = 'daily' in when ? dailyNext(when.daily, now, start) : now + when.every * 60_000;
    return first === null || (due && first > Date.parse(due)) ? null : new Date(first).toISOString();
  }
  if ('at' in when) return when.at;
  if (!due) return null;
  return new Date(new Date(due).getTime() - when.beforeDue * 60_000).toISOString();
}

/**
 * When a daily reminder goes off next after `after` (ms), not before the day `from` is on (when its task starts). By
 * the clock in its time zone, like reminder_day_time() in supabase/schema.sql: change both together.
 */
export function dailyNext(d: Daily, after: number, from: string | null): number | null {
  const dayAt = (t: number) => Math.floor((t + clockAhead(t, d.zone)) / DAY_MS) * DAY_MS;
  const [h, m] = d.clock.split(':').map(Number);
  const first = Math.max(dayAt(after), from ? dayAt(Date.parse(from)) : -Infinity);
  for (let day = first; day <= first + 8 * DAY_MS; day += DAY_MS) {
    if (!d.days.includes(dayOfWeek(day))) continue;
    const t = fromClock(day + (h * 60 + m) * 60_000, d.zone);
    if (t > after) return t;
  }
  return null;
}

/** It comes again and again: every so often, or daily. */
export const repeats = (r: Pick<Reminder, 'every' | 'daily'>): boolean => Boolean(r.every || r.daily);

/**
 * When a reminder goes off next after `after` (ms), or null when it won't any more (or can't yet). A repeating one
 * goes off at its first time, then every so often, up to the task's due date.
 */
export function nextFire(r: Pick<Reminder, 'at' | 'firesAt' | 'every' | 'daily' | 'from' | 'until' | 'createdAt'>, after: number): number | null {
  if (r.at && (r.every || r.daily)) {
    const start = Date.parse(r.at);
    const step = (r.every ?? 0) * 60_000;
    const told = r.firesAt ? Date.parse(r.firesAt) : 0; // (a daily one's next time as the database worked it out)
    const t = r.daily
      ? told > after ? told : dailyNext(r.daily, Math.max(after, Date.parse(r.createdAt)), r.from) // (of a repeating task: from its last one on)
      : start > after ? start : start + (Math.floor((after - start) / step) + 1) * step;
    return t === null || (r.until && t > Date.parse(r.until)) ? null : t;
  }
  const t = r.firesAt ? Date.parse(r.firesAt) : NaN;
  return t > after ? t : null;
}

/** The next reminder of a task that's still to come, and when it goes off. */
export function nextReminder(list: Reminder[] | undefined, now: number): { reminder: Reminder; at: string } | null {
  let best: { reminder: Reminder; t: number } | null = null;
  for (const r of list ?? []) {
    const t = nextFire(r, now);
    if (t !== null && (!best || t < best.t)) best = { reminder: r, t };
  }
  return best && { reminder: best.reminder, at: new Date(best.t).toISOString() };
}

/** How far away a time is: "in 25 min", "in 2 hours", "in 3 days", "now", or null once it's passed. */
export function untilText(iso: string, now: number): string | null {
  const mins = Math.round((Date.parse(iso) - now) / 60_000);
  if (mins < 0) return null;
  if (mins < 1) return 'now';
  if (mins < 60) return `in ${mins} min`;
  if (mins < 36 * 60) return `in ${plural(Math.round(mins / 60), 'hour')}`;
  return `in ${plural(Math.round(mins / 1440), 'day')}`;
}

/** Under a reminder that went off: "Due today, 10:00 pm · in 1 hour", "Overdue: it was due today, 6:00 pm". With no due
 * date: the time it was for (`at`), "Your reminder for 8:00 am". */
export function dueLine(due: string | null, now: number, at: string | null = null): string {
  if (!due) return at ? `Your reminder for ${clockTime(at)}` : 'No due date';
  const until = untilText(due, now);
  return until ? `Due ${dueWhen(due)} · ${until}` : `Overdue: it was due ${dueWhen(due)}`;
}

/** Quick set times for "At a time": later today (if it's still ahead), tomorrow morning and evening. */
export function quickTimes(now: Date): { label: string; at: Date }[] {
  const at = (days: number, hour: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const soon = now.getTime() + 15 * 60_000; // at least 15 minutes ahead
  return [
    { label: 'Today 6 pm', at: at(0, 18) },
    { label: 'Tonight 9 pm', at: at(0, 21) },
    { label: 'Tomorrow 9 am', at: at(1, 9) },
    { label: 'Tomorrow 6 pm', at: at(1, 18) },
  ].filter((q) => q.at.getTime() > soon).slice(-3);
}
