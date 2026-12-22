// Reminders (Personal mode): the words and times shown for them. The database keeps them (services/reminders.ts).
import type { AppNotification, Reminder, ReminderWhen } from '../types';
import { dueWhen, formatDateTime } from './dates';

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

/** How often: "Every 30 min", "Every hour", "Every 3 hours". */
export function everyText(minutes: number): string {
  if (minutes === 60) return 'Every hour';
  if (minutes === 1440) return 'Every day';
  return `Every ${spanText(minutes)}`;
}

/** A reminder in a few words: "Today, 9:00 pm", "1 hour before it’s due", "When it’s due", "Every hour". */
export function reminderText(r: Pick<Reminder, 'at' | 'beforeDue'> & { every?: number | null }): string {
  if (r.every) return everyText(r.every);
  if (r.at) return formatDateTime(r.at);
  if (!r.beforeDue) return 'When it’s due';
  return `${spanText(r.beforeDue)} before it’s due`;
}

/** The same, for one that's still being picked. */
export const whenText = (when: ReminderWhen) =>
  'every' in when
    ? everyText(when.every)
    : 'at' in when
      ? formatDateTime(when.at)
      : reminderText({ at: null, beforeDue: when.beforeDue });

/** When it goes off (first), for a task due at `due` (ISO or null): null when it can't (no due date yet; a repeating
 * one that would start after it's due). */
export function firesAt(when: ReminderWhen, due: string | null, now = Date.now()): string | null {
  if ('every' in when) {
    const first = now + when.every * 60_000;
    return due && first > Date.parse(due) ? null : new Date(first).toISOString();
  }
  if ('at' in when) return when.at;
  if (!due) return null;
  return new Date(new Date(due).getTime() - when.beforeDue * 60_000).toISOString();
}

/**
 * When a reminder goes off next after `after` (ms), or null when it won't any more (or can't yet). A repeating one
 * goes off at its first time, then every so often, up to the task's due date.
 */
export function nextFire(r: Pick<Reminder, 'at' | 'firesAt' | 'every' | 'until'>, after: number): number | null {
  if (r.every && r.at) {
    const start = Date.parse(r.at);
    const step = r.every * 60_000;
    const t = start > after ? start : start + (Math.floor((after - start) / step) + 1) * step;
    return r.until && t > Date.parse(r.until) ? null : t;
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

/** Under a reminder that went off: "Due today, 10:00 pm · in 1 hour", "Overdue: it was due today, 6:00 pm". */
export function dueLine(due: string | null, now: number): string {
  if (!due) return 'No due date';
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
