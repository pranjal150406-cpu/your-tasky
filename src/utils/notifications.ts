import type { AppNotification, NotificationGroup, NotificationKind } from '../types';

/** Where pressing a notification takes you (null: nowhere, e.g. a team you were removed from). */
export type NotificationTarget =
  | { to: 'chat'; teamId: string; taskId: string }
  | { to: 'task'; teamId: string; taskId: string }
  | { to: 'personal-task'; taskId: string }
  | { to: 'members'; teamId: string }
  | { to: 'team'; teamId: string }
  | { to: 'dm'; chatId: string };

const TASK_KINDS: NotificationKind[] = [
  'task_given',
  'task_started',
  'task_submitted',
  'task_unsubmitted',
  'task_done',
  'task_sent_back',
  'task_reopened',
  'task_due_changed',
  'task_edited',
  'due_soon',
  'overdue',
  'reminder',
];

/** The filter in the bell's list (the funnel at the top). */
export type NotificationFilter = 'all' | 'tasks' | 'chats' | 'reminders' | 'teams';

/**
 * The filter's choices, with the kinds each shows (null: all of them). `what` names them in "No chat notifications"
 * and on the bin. Every kind is in exactly one.
 */
export const NOTIFICATION_FILTERS: { id: NotificationFilter; label: string; kinds: NotificationKind[] | null; what: string }[] = [
  { id: 'all', label: 'All', kinds: null, what: '' },
  {
    id: 'tasks',
    label: 'Tasks',
    kinds: ['task_given', 'task_taken', 'task_deleted', 'task_started', 'task_submitted', 'task_unsubmitted', 'task_done',
      'task_sent_back', 'task_reopened', 'task_due_changed', 'task_edited'],
    what: 'task',
  },
  { id: 'chats', label: 'Chats', kinds: ['chat', 'dm'], what: 'chat' },
  { id: 'reminders', label: 'Reminders', kinds: ['due_soon', 'overdue', 'reminder'], what: 'reminder' },
  {
    id: 'teams',
    label: 'Teams & people',
    kinds: ['member_joined', 'member_left', 'removed', 'team_handed_over', 'team_new_owner', 'team_renamed', 'team_deleted'],
    what: 'team',
  },
];

/** "2 tasks waiting for your check" (handed in to you; the bell blinks until you've checked them). */
export const waitingText = (n: number) => `${n} task${n === 1 ? '' : 's'} waiting for your check`;

export function targetOf(n: AppNotification): NotificationTarget | null {
  if (n.kind === 'dm') return n.dmChatId && n.dmOpen ? { to: 'dm', chatId: n.dmChatId } : null;
  if (n.taskId && n.taskOpen) {
    if (n.taskPersonal) return TASK_KINDS.includes(n.kind) ? { to: 'personal-task', taskId: n.taskId } : null;
    if (!n.teamId) return null;
    if (n.kind === 'chat') return { to: 'chat', teamId: n.teamId, taskId: n.taskId };
    if (TASK_KINDS.includes(n.kind)) return { to: 'task', teamId: n.teamId, taskId: n.taskId };
  }
  if (n.teamId && n.teamOpen) {
    if (n.kind === 'member_joined' || n.kind === 'member_left') return { to: 'members', teamId: n.teamId };
    if (n.kind === 'team_handed_over' || n.kind === 'team_new_owner' || n.kind === 'team_renamed') return { to: 'team', teamId: n.teamId };
  }
  return null;
}

/** The switches in Settings → Notifications, in the order they show. */
export const NOTIFICATION_SWITCHES: { heading: string; items: { group: NotificationGroup; label: string; hint: string }[] }[] = [
  {
    heading: 'Tasks',
    items: [
      { group: 'given', label: 'Tasks given to you', hint: 'Someone gives you a task, gives it to someone else, or deletes it.' },
      { group: 'checked', label: 'Your work checked', hint: 'The team owner marks your task Done, sends it back, or opens it again.' },
      { group: 'changes', label: 'Changes to your tasks', hint: 'The team owner changes the due date or details of a task given to you.' },
      { group: 'progress', label: 'Work on tasks you gave', hint: 'Someone starts a task you gave them, or hands it in.' },
    ],
  },
  {
    heading: 'Chats',
    items: [
      { group: 'chat', label: 'Task chats', hint: 'New messages and files in a task’s chat.' },
      { group: 'dm', label: 'Personal chats', hint: 'New messages and files from someone in your teams.' },
    ],
  },
  {
    heading: 'Reminders',
    items: [
      { group: 'due_soon', label: 'Due soon', hint: 'A task you do is due within a day (your own tasks too).' },
      { group: 'overdue', label: 'Overdue', hint: 'A task is past its due date: yours, and the ones you gave.' },
    ],
  },
  {
    heading: 'Teams',
    items: [
      { group: 'people', label: 'People joining and leaving', hint: 'Someone joins or leaves a team you own.' },
      { group: 'teams', label: 'Changes to your teams', hint: 'You’re removed from a team, or a team is renamed, handed over or deleted.' },
    ],
  },
];
