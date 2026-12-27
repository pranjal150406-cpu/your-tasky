import type { Task } from '../types';
import { clockParts, dayHeading, daysAway, dayShort, lateBy, startOfDay, timeLeft } from './dates';
import { isDueToday, isOverdue, matchesView, type View } from './taskFilters';

/** Today, Upcoming, Overdue and Completed: the pages with a colour and a look of their own (asked by the user 27 Dec 2026). */
export type DayView = Exclude<View, 'all'>;

/** Their two looks, with a switch between them: a coloured top with the tasks on a line under it, or big colour cards. */
export type Look = 'list' | 'cards';

/** As a page opens, its first cards come in one after the other: only this many (the rest come with the last of them). */
export const DEALT = 9;

/** What puts a task on its day: when it's due, or on Completed, when it was finished. */
const dayOf = (t: Task, view: DayView) => (view === 'completed' ? t.completedAt : t.dueDate);

export interface DayGroup {
  key: string;
  /** The day itself (for its calendar sheet), if it's known. */
  day: Date | null;
  /** "Tomorrow", "Wednesday, December 30", "3 days late". */
  name: string;
  tasks: Task[];
  /** How many tasks are on the days before it. */
  from: number;
}

/** The tasks by day, each day with its heading. (They come sorted by that day.) */
export function byDay(tasks: Task[], view: DayView, now: Date): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const [from, task] of tasks.entries()) {
    const at = dayOf(task, view);
    const day = at ? startOfDay(new Date(at)) : null;
    const key = day ? String(day.getTime()) : 'none';
    if (groups.at(-1)?.key !== key) {
      const name = !at ? 'Some time ago' : view !== 'overdue' ? dayHeading(at, now) : daysAway(at, now) === 0 ? 'Due today' : `${lateBy(at, now)} late`;
      groups.push({ key, day, name, tasks: [], from });
    }
    groups.at(-1)!.tasks.push(task);
  }
  return groups;
}

/** What stands beside a task on the line (DayLine): its time, and under it what the day over it doesn't say. */
export interface Beside {
  /** "4:00", and "PM" after it (or before it: clockParts). */
  time: string;
  before: string;
  after: string;
  /** "in 1 h 40 min", "2 h late", "Tomorrow". Can be ''. */
  more: string;
  late: boolean;
}

/** `underDay`: the task stands under its day's heading. */
export function besideTask(task: Task, view: DayView, now: Date, underDay: boolean): Beside {
  const at = dayOf(task, view);
  if (!at) return { time: '', before: '', after: '', more: underDay ? '' : 'Some time ago', late: false };
  const late = isOverdue(task, now);
  const today = daysAway(at, now) === 0;
  let more = underDay ? '' : dayShort(at, now);
  if (late && (today || !underDay)) more = `${lateBy(at, now)} late`;
  else if (view === 'today') more = timeLeft(at, now);
  return { ...clockParts(at), more, late };
}

export interface WeekDay {
  /** The start of the day. */
  at: Date;
  tasks: Task[];
}

/** Seven days with their tasks: from tomorrow on (Upcoming), or up to today (Completed). */
export function sevenDays(tasks: Task[], view: 'upcoming' | 'completed', now: Date): WeekDay[] {
  const first = view === 'upcoming' ? 1 : -6;
  const week = Array.from({ length: 7 }, (_, i): WeekDay => {
    const at = startOfDay(now);
    at.setDate(at.getDate() + first + i);
    return { at, tasks: [] };
  });
  for (const t of tasks) {
    const at = dayOf(t, view);
    if (at) week[daysAway(at, now) - first]?.tasks.push(t);
  }
  return week;
}

/** Finished tasks that were due today: with the ones still to do, they're today's work. */
export const doneToday = (tasks: Task[], now: Date) => tasks.filter((t) => t.status === 'done' && isDueToday(t, now)).length;

/**
 * What a page says under its name, from all its tasks (also the ones a search or a filter hides). With nothing on the
 * page it says little: the drawing there says the rest (NothingHere).
 */
export function pageLine(view: DayView, tasks: Task[], now: Date): string {
  const here = tasks.filter((t) => matchesView(t, view, now));
  const n = here.length;
  switch (view) {
    case 'today': {
      const done = doneToday(tasks, now);
      return [n && `${n} left`, done && `${done} done`].filter(Boolean).join(' · ');
    }
    case 'upcoming': {
      const week = sevenDays(here, view, now).reduce((sum, day) => sum + day.tasks.length, 0);
      const later = n > week ? `, ${n - week} later` : '';
      return `${week ? `${week} task${week === 1 ? '' : 's'}` : 'Nothing'} in the next 7 days${later}`;
    }
    case 'overdue':
      return n ? `${n} ${n === 1 ? 'task is' : 'tasks are'} late` : 'All caught up';
    case 'completed': {
      const week = sevenDays(here, view, now).reduce((sum, day) => sum + day.tasks.length, 0);
      return `${week || (n ? 'None' : 'Nothing')} in the last 7 days${n > week ? ` · ${n} in all` : ''}`;
    }
  }
}
