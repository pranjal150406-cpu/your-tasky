import type { TeamTask } from '../types';
import { startOfDay } from './dates';

/**
 * Where a team task stands, as both people see it:
 * - overdue: the due date has passed and it isn't submitted or done
 * - submitted: handed in on time (or with no due date): waiting for the owner's check
 * - submitted_late: handed in after the due date
 */
export type TeamTaskState = 'todo' | 'in_progress' | 'overdue' | 'submitted' | 'submitted_late' | 'done';

export function teamTaskState(task: TeamTask, now: Date = new Date()): TeamTaskState {
  if (task.status === 'done') return 'done';
  if (task.status === 'submitted') {
    // Submitted before the deadline never counts as overdue (decided 14 Dec 2026).
    const late = task.dueDate && task.submittedAt && Date.parse(task.submittedAt) > Date.parse(task.dueDate);
    return late ? 'submitted_late' : 'submitted';
  }
  if (task.dueDate && Date.parse(task.dueDate) < now.getTime()) return 'overdue';
  return task.status;
}

/** Is it waiting for the owner to check it? */
export const isWaiting = (state: TeamTaskState) => state === 'submitted' || state === 'submitted_late';

/**
 * How soon an open task is due, for its card's look (picked by the user 25 Dec 2026, look C: due today glows warm,
 * due tomorrow softer): 'today', 'tomorrow', or null: due later, no due date, or it's late, handed in or done
 * (those cards have their own looks).
 */
export function dueSoon(task: TeamTask, now: Date = new Date()): 'today' | 'tomorrow' | null {
  const state = teamTaskState(task, now);
  if (!task.dueDate || (state !== 'todo' && state !== 'in_progress')) return null;
  // Whole days between the two dates (rounded: a day with a clock change is 23 or 25 hours long).
  const days = Math.round((startOfDay(new Date(task.dueDate)).getTime() - startOfDay(now).getTime()) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : null;
}

/**
 * The order of a list. The owner sees first what needs them (handed in, waiting for a check), then what's
 * late; the member sees first what's late, then what's still to do. Done always goes last.
 * Then by due date (no date last), then newest first.
 */
export function sortTeamTasks(tasks: TeamTask[], viewer: 'owner' | 'member', now: Date = new Date()): TeamTask[] {
  const rank = (t: TeamTask) => {
    const state = teamTaskState(t, now);
    if (state === 'done') return 3;
    if (viewer === 'owner') return isWaiting(state) ? 0 : state === 'overdue' ? 1 : 2;
    return state === 'overdue' ? 0 : isWaiting(state) ? 2 : 1;
  };
  return [...tasks].sort((a, b) => {
    const diff = rank(a) - rank(b);
    if (diff) return diff;
    if (a.dueDate !== b.dueDate) {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate.localeCompare(b.dueDate);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}
