import type { Priority, TaskStatus } from './types';

export const APP_NAME = 'Your Tasky';

/** Simple "looks like an email" check: something@something.something */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Longest name a person can have (the database's profiles table allows the same). */
export const NAME_MAX = 80;

/** Longest name and details a task can have (the database's tasks table allows the same). */
export const TASK_TITLE_MAX = 500;
export const TASK_DETAILS_MAX = 10_000;

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  submitted: 'Submitted',
  done: 'Done',
};

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

/** The statuses of a personal task ('submitted' is for team tasks only). */
export const STATUSES: TaskStatus[] = ['todo', 'in_progress', 'done'];
/** The steps a member moves a team task through (only the owner marks it Done). */
export const MEMBER_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'submitted'];
export const PRIORITIES: Priority[] = ['low', 'medium', 'high'];
