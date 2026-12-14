export type Priority = 'low' | 'medium' | 'high';
export type TaskStatus = 'todo' | 'in_progress' | 'done';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** A guest: signed in with one click, no email or password yet. */
  isGuest: boolean;
}

export interface Task {
  id: string;
  userId: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  /** When work on the task is planned to begin (ISO string). */
  startDate: string | null;
  /** When the task should be finished (ISO string). */
  dueDate: string | null;
  /** When the task was actually marked done (ISO string). */
  completedAt: string | null;
  /** When the task was given / added (ISO string). */
  createdAt: string;
  updatedAt: string;
}

/** The fields a user can edit on a task. */
export type TaskInput = Pick<Task, 'title' | 'description' | 'status' | 'priority' | 'startDate' | 'dueDate'>;
