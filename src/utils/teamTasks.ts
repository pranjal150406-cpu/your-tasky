import { STATUS_LABELS } from '../constants';
import type { TeamTask } from '../types';
import { dayFromToday } from './dates';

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

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** The status badge: what both people need to know at a glance. */
export function stateLabel(state: TeamTaskState, task: TeamTask, viewer: 'owner' | 'member'): { text: string; className: string } {
  switch (state) {
    case 'submitted':
      return {
        text: viewer === 'owner' ? 'Submitted · waiting for your check' : `Submitted · waiting for ${firstName(task.ownerName)}`,
        className: 'status-submitted',
      };
    case 'submitted_late':
      return {
        text: viewer === 'owner' ? 'Submitted late · waiting for your check' : 'Submitted late',
        className: 'status-late',
      };
    default: // overdue shows its status here, and "Overdue · <date>" in red next to it
      return { text: STATUS_LABELS[task.status], className: `status-${task.status}` };
  }
}

/**
 * Who's on the other side of a task's chat: for the owner, the person doing it ("Nobody" once their account was
 * deleted); for them, the owner. The same in the list of chats and in the chat.
 */
export function chatPartner(task: TeamTask, userId: string): { id: string | null; name: string } {
  if (task.ownerId !== userId) return { id: task.ownerId, name: task.ownerName };
  return { id: task.assigneeId, name: task.assigneeName ?? (task.assigneeId ? 'Someone' : 'Nobody') };
}

/**
 * How soon an open task is due, for its card's look (asked by the user 25 Dec 2026: due today glows in its priority's colour,
 * due tomorrow softer): 'today', 'tomorrow', or null: due later, no due date, or it's late, handed in or done
 * (those cards have their own looks).
 */
export function dueSoon(task: TeamTask, now: Date = new Date()): 'today' | 'tomorrow' | null {
  const state = teamTaskState(task, now);
  if (!task.dueDate || (state !== 'todo' && state !== 'in_progress')) return null;
  return dayFromToday(task.dueDate, now);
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
