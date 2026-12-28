import type { Task } from '../types';
import { startOfDay } from './dates';

export type View = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';
export type SortKey = 'due' | 'priority' | 'created';

export const sortOptions = (view: View): { value: SortKey; label: string }[] => [
  { value: 'due', label: view === 'completed' ? 'Sort: Finished' : 'Sort: Due date' },
  { value: 'priority', label: 'Sort: Priority' },
  { value: 'created', label: 'Sort: Newest' },
];

/** Has it a filter by status? (On the others, the page already says it.) */
export const filtersStatus = (view: View) => view === 'all' || view === 'today';

export const isActive = (t: Task) => t.status !== 'done';

/** A task's name inside a short note: at most 40 characters. */
export const shortName = (title: string, most = 40) => (title.length > most ? `${title.slice(0, most - 1).trimEnd()}…` : title);

export function isOverdue(t: Task, now: Date = new Date()): boolean {
  return isActive(t) && !!t.dueDate && new Date(t.dueDate) < now;
}

/** Due at some time today (finished or not). */
export function isDueToday(t: Task, now: Date = new Date()): boolean {
  const today = startOfDay(now);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  return !!t.dueDate && new Date(t.dueDate) >= today && new Date(t.dueDate) < tomorrow;
}

export function matchesView(t: Task, view: View, now: Date = new Date()): boolean {
  const today = startOfDay(now);
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);

  switch (view) {
    case 'all':
      return true;
    case 'today':
      // What has to be finished today. A task that only starts today (due later) is in Upcoming, not here.
      return isActive(t) && isDueToday(t, now);
    case 'upcoming':
      return isActive(t) && !!t.dueDate && new Date(t.dueDate) >= tomorrow;
    case 'overdue':
      return isOverdue(t, now);
    case 'completed':
      return t.status === 'done';
  }
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

/** Earlier dates first; tasks without a date go last. */
function compareDates(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a.localeCompare(b);
}

/** `finished`: what was finished last comes first (the Completed page; the days there are the days you finished them). */
export function sortTasks(tasks: Task[], key: SortKey | 'finished'): Task[] {
  return [...tasks].sort((a, b) => {
    // Finished tasks always sink to the bottom.
    const doneDiff = Number(a.status === 'done') - Number(b.status === 'done');
    if (doneDiff !== 0) return doneDiff;
    switch (key) {
      case 'due':
        return compareDates(a.dueDate, b.dueDate) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      case 'priority':
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || compareDates(a.dueDate, b.dueDate);
      case 'created':
        return b.createdAt.localeCompare(a.createdAt);
      case 'finished':
        return (b.completedAt ?? '').localeCompare(a.completedAt ?? '');
    }
  });
}
