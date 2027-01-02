// Tasks that repeat (your own ones; asked by the user 2 Jan 2027): when the next one is due, and the words for it.
//
// A repeating task is one task all the time, so its reminders, details and edits stay with it. Ticked, it moves on to its
// next date, and a finished copy of it stays (in the green box and on Completed). One you missed stays, late, until you
// tick it: then the next one is the first that's still ahead (a week away isn't seven late cards; both picked by the
// user). All of it is worked out here, and what's sent are the new dates themselves: so it works without internet too,
// and sent twice, it's still one step.
import type { Repeat, RepeatRule, Task, TaskInput } from '../types';
import { daysText } from './reminders';
import { clockAhead, dayOfWeek, DAY_MS, deviceZone, fromClock } from './zones';

/** "Every … days": at most (the database says so too). */
export const EVERY_MOST = 365;

// A day below is its first moment on the clock, written as if it were UTC (like `local` in zones.ts).

/** What the clock in `zone` shows at a time: the day, and how far into it (ms). */
function onClock(t: number, zone: string): { day: number; clock: number } {
  const local = t + clockAhead(t, zone);
  const day = Math.floor(local / DAY_MS) * DAY_MS;
  return { day, clock: local - day };
}
const dayOf = (iso: string, zone: string) => onClock(Date.parse(iso), zone).day;
/** "2027-01-09" */
const dayKey = (day: number) => new Date(day).toISOString().slice(0, 10);

/** The day it's planned for: its due date's, unless you moved this one. */
const plannedDay = (due: string, repeat: Repeat) => (repeat.on ? Date.parse(repeat.on) : dayOf(due, repeat.zone));

/** The day `day` of a month, or its last one. (A month after December is in the next year.) */
function dayInMonth(year: number, month: number, day: number): number {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(day, last));
}

/** The days it comes on after the day `from`, one after the other. (Never without an end, whatever is saved.) */
function* daysAfter(rule: RepeatRule, from: number): Generator<number> {
  const every = Math.max(1, Math.floor(rule.every) || 1);
  const first = new Date(from);
  const monday = from - (dayOfWeek(from) - 1) * DAY_MS;
  for (let n = 0; n < 100_000; n++) {
    if (rule.unit === 'day') yield from + (n + 1) * every * DAY_MS;
    else if (rule.unit === 'week') {
      for (const d of rule.days ?? [dayOfWeek(from)]) {
        const day = monday + (n * every * 7 + d - 1) * DAY_MS;
        if (day > from) yield day;
      }
    } else {
      const months = n * every * (rule.unit === 'year' ? 12 : 1);
      const day = dayInMonth(first.getUTCFullYear(), first.getUTCMonth() + months, rule.day ?? first.getUTCDate());
      if (day > from) yield day;
    }
  }
}

/** The next one: the first of its days after this one that's still ahead, at the same time on the clock. */
function nextOne(due: string, repeat: Repeat, now: number): { at: number; day: number } {
  const { zone } = repeat;
  const { day: dueDay, clock } = onClock(Date.parse(due), zone);
  const today = onClock(now, zone).day;
  for (const day of daysAfter(repeat, plannedDay(due, repeat))) {
    if (day <= dueDay || day < today) continue;
    const at = fromClock(day + clock, zone);
    if (at > now) return { at, day };
  }
  throw new Error('There’s no next date for this task.');
}

/** When the one after this is due (ISO), as things are now. */
export const nextDue = (due: string, repeat: Repeat, now = Date.now()): string => new Date(nextOne(due, repeat, now).at).toISOString();

/** So many days later, at the same time on the clock. */
function daysLater(iso: string, days: number, zone: string): string {
  const t = Date.parse(iso);
  return new Date(fromClock(t + clockAhead(t, zone) + days * DAY_MS, zone)).toISOString();
}

// ─────────────────────────────────────────────────────────── A tick ────

/**
 * The id of the finished copy: the task's own, with the due date in place of its last part. Always the same for the same
 * one: ticked on two devices, or sent twice, it's one copy. (The database finds a task's copies by it too.)
 */
export const finishedId = (taskId: string, due: string): string =>
  taskId.slice(0, 24) + Math.abs(Math.floor(Date.parse(due) / 1000)).toString(16).padStart(12, '0');

/** A repeating task is ticked: what changes on it (its next date), and its finished copy. */
export function tickRepeating(task: Task, now = Date.now()): { change: Partial<TaskInput>; finished: { id: string; input: TaskInput } } {
  const due = task.dueDate!;
  const { on, last: _, ...rest } = task.repeat!;
  const { zone } = rest;
  const next = nextOne(due, task.repeat!, now);
  const dueDate = new Date(next.at).toISOString();
  // Its start goes along by as many days (as planned: one you moved doesn't change the others).
  const along = (from: number) => task.startDate && daysLater(task.startDate, Math.round((next.day - from) / DAY_MS), zone);
  let startDate = along(plannedDay(due, task.repeat!));
  if (startDate && startDate > dueDate) startDate = along(dayOf(due, zone));
  const { title, description, priority } = task;
  return {
    change: {
      status: 'todo',
      startDate,
      dueDate,
      repeat: { ...rest, times: rest.times + 1, last: { start: task.startDate, due, ...(on && { on }) } },
    },
    finished: {
      id: finishedId(task.id, due),
      input: { title, description, priority, status: 'done', startDate: task.startDate, dueDate: due, repeat: null },
    },
  };
}

/** The repeating task whose last tick made this finished one, if there is one: then that tick can be taken back. */
export const repeatingOf = (tasks: Task[], finished: Task): Task | undefined =>
  tasks.find((t) => t.repeat?.last && t.status !== 'done' && finishedId(t.id, t.repeat.last.due) === finished.id);

/** Its last tick is taken back: what changes on the repeating task (the finished copy goes). */
export function untickRepeating(task: Task): Partial<TaskInput> {
  const { on: _, last, ...rest } = task.repeat!;
  if (!last) return {};
  return { startDate: last.start, dueDate: last.due, repeat: { ...rest, times: Math.max(0, rest.times - 1), ...(last.on && { on: last.on }) } };
}

// ─────────────────────────────────────────────── Setting one (the window) ────

const isOn = (rule: RepeatRule, day: number): boolean => {
  const d = new Date(day);
  if (rule.unit === 'day') return true;
  if (rule.unit === 'week') return rule.days?.includes(dayOfWeek(day)) ?? true;
  return dayInMonth(d.getUTCFullYear(), d.getUTCMonth(), rule.day ?? d.getUTCDate()) === day;
};

/** The first one's due date: `due`, if that's on one of its days. Else the first of them after it that's still ahead. */
export function firstDue(due: string, rule: RepeatRule, now = Date.now()): string {
  const zone = deviceZone();
  const { day: dueDay, clock } = onClock(Date.parse(due), zone);
  if (isOn(rule, dueDay)) return due;
  for (let day = Math.max(dueDay, onClock(now, zone).day), n = 0; n < 400; n++, day += DAY_MS) {
    const at = fromClock(day + clock, zone);
    if (isOn(rule, day) && at > now) return new Date(at).toISOString();
  }
  return due;
}

/** The weekday (1 Monday … 7 Sunday) and the day of the month of a due date here. */
export function dayParts(due: string): { weekday: number; day: number } {
  const day = dayOf(due, deviceZone());
  return { weekday: dayOfWeek(day), day: new Date(day).getUTCDate() };
}

const sameRule = (a: RepeatRule, b: RepeatRule) =>
  a.unit === b.unit && a.every === b.every && (a.days ?? []).join() === (b.days ?? []).join() && (a.day ?? 0) === (b.day ?? 0);

/** What's saved: this rule on a task due at `due`. `before`: the task as it was. The same as before if nothing changed. */
export function repeatFor(rule: RepeatRule, due: string, before: Pick<Task, 'dueDate' | 'repeat'> | null): Repeat {
  const old = before?.repeat;
  const zone = deviceZone();
  if (!old || !before.dueDate || !sameRule(rule, old)) return { ...rule, zone, times: old?.times ?? 0, ...(old?.last && { last: old.last }) };
  if (Date.parse(due) === Date.parse(before.dueDate)) return old;
  // Another date for the same rule: only this one moves, and the next ones come on their days as before. (Every so many
  // days: they count from the new date.) Another time on the clock is for all that follow.
  const { on: _, ...rest } = old;
  const planned = plannedDay(before.dueDate, old);
  return { ...rest, zone, ...(rule.unit !== 'day' && dayOf(due, zone) !== planned && { on: dayKey(planned) }) };
}

// ───────────────────────────────────────────────────────────── Words ────

/** "2nd" */
export const nth = (n: number): string => {
  const end = n > 10 && n < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${end}`;
};

/** "Every day", "Every Saturday", "Every Mon and Thu", "Monday to Friday", "Every 2 weeks on Saturday", "Every month on the 2nd", "Every year on Jan 2". */
export function repeatRuleText(rule: RepeatRule, due: string, zone = deviceZone()): string {
  const often = rule.every === 1 ? `Every ${rule.unit}` : `Every ${rule.every} ${rule.unit}s`;
  if (rule.unit === 'day') return often;
  if (rule.unit === 'week') {
    const on = daysText(rule.days ?? [dayOfWeek(dayOf(due, zone))]);
    const range = / to /.test(on);
    if (rule.every === 1) return range || on.startsWith('Every') ? on : `Every ${on}`;
    return range ? `${often}, ${on}` : on === 'Every day' ? `${often}, on all days` : `${often} on ${on.replace('Every ', '')}`;
  }
  const from = new Date(dayOf(due, zone));
  const day = rule.day ?? from.getUTCDate();
  if (rule.unit === 'month') return `${often} on the ${day === 31 ? 'last day' : nth(day)}`;
  const at = new Date(dayInMonth(2000, from.getUTCMonth(), day)); // (a year with a February 29)
  return `${often} on ${at.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** The same, for a task that has it. */
export const repeatText = (repeat: Repeat, due: string): string =>
  repeatRuleText(repeat, repeat.on ? new Date(fromClock(Date.parse(repeat.on), repeat.zone)).toISOString() : due, repeat.zone);
