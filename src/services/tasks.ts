// Task storage. Two versions behind one interface:
// - cloud: the `tasks` table in Supabase (see supabase/schema.sql)
// - local: this browser's localStorage (the fallback when no keys are set)
import { TASK_DETAILS_MAX, TASK_TITLE_MAX } from '../constants';
import type { Priority, Repeat, Task, TaskInput, TaskStatus } from '../types';
import { signOutDeletedAccount } from './auth';
import { gotNoAnswer, unreachable, UnreachableError } from './internet';
import { read, write } from './storage';
import { loginIsFresh, supabase } from './supabase';

/** The task isn't on the server any more: deleted on another device. */
export class TaskGoneError extends Error {
  constructor() {
    super('That task isn’t there any more: it was deleted on another device.');
    this.name = 'TaskGoneError';
  }
}

interface TaskService {
  list(userId: string): Promise<Task[]>;
  /** `id`: the new task's own. Sent twice (the first answer got lost), it's still one task. */
  create(userId: string, input: TaskInput, id: string): Promise<Task>;
  update(id: string, changes: Partial<TaskInput>): Promise<Task>;
  /** One or more (a card's bin, "Delete all completed tasks"): one request (per 100), not one per task. */
  removeMany(ids: string[]): Promise<void>;
}

// ---------------------------------------------------------------- local ----

const TASKS_KEY = 'tasks';
const readAll = () => read<Task[]>(TASKS_KEY, []);

const localTasks: TaskService = {
  async list(userId) {
    return readAll().filter((t) => t.userId === userId);
  },

  async create(userId, input, id) {
    const now = new Date().toISOString();
    const task: Task = {
      ...input,
      id,
      userId,
      completedAt: input.status === 'done' ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    write(TASKS_KEY, [...readAll().filter((t) => t.id !== id), task]);
    return task;
  },

  async update(id, changes) {
    const tasks = readAll();
    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) throw new Error('Task not found.');
    const prev = tasks[index];
    const now = new Date().toISOString();
    const next: Task = { ...prev, ...changes, updatedAt: now };
    if (changes.status !== undefined) {
      // Record the moment a task is finished; clear it if reopened.
      next.completedAt = changes.status === 'done' ? (prev.completedAt ?? now) : null;
    }
    tasks[index] = next;
    write(TASKS_KEY, tasks);
    return next;
  },

  async removeMany(ids) {
    const gone = new Set(ids);
    write(
      TASKS_KEY,
      readAll().filter((t) => !gone.has(t.id)),
    );
  },
};

// ---------------------------------------------------------------- cloud ----

/** A row of the `tasks` table (Postgres uses snake_case). */
interface TaskRow {
  id: string;
  user_id: string;
  /** Set on team tasks (Team mode); those are loaded by services/teamTasks.ts instead. */
  team_id?: string | null;
  title: string;
  description: string;
  status: TaskStatus;
  priority: Priority;
  start_date: string | null;
  due_date: string | null;
  /** Missing until schema.sql is run again for tasks that repeat. */
  repeat?: Repeat | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

// Postgres sends "2026-12-05T06:00:00+00:00"; the app compares dates as ISO strings, so normalise.
const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

/** The database has tasks that repeat (known from the first task it sends). Without, "doesn't repeat" isn't sent to it. */
let canRepeat = false;

function fromRow(r: TaskRow): Task {
  canRepeat = r.repeat !== undefined;
  return {
    id: r.id,
    userId: r.user_id,
    title: r.title,
    description: r.description,
    status: r.status,
    priority: r.priority,
    startDate: iso(r.start_date),
    dueDate: iso(r.due_date),
    repeat: r.repeat ?? null,
    completedAt: iso(r.completed_at),
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

function toRow(input: Partial<TaskInput>): Partial<TaskRow> {
  const row: Partial<TaskRow> = {};
  if (input.title !== undefined) row.title = input.title;
  if (input.description !== undefined) row.description = input.description;
  if (input.status !== undefined) row.status = input.status;
  if (input.priority !== undefined) row.priority = input.priority;
  if (input.startDate !== undefined) row.start_date = input.startDate;
  if (input.dueDate !== undefined) row.due_date = input.dueDate;
  if (input.repeat || (input.repeat === null && canRepeat)) row.repeat = input.repeat;
  return row;
}

/**
 * The database refused a task's name or details as too long (its own limit, the same as the window's): in plain words.
 * (The window stops you at the limit, so this is only a safety net.) Also used by services/teamTasks.ts.
 */
export function tooLong(error: { message: string; code?: string }): string | null {
  if (error.code !== '23514') return null;
  if (error.message.includes('tasks_title_check')) return `That name is too long: a task’s name can be up to ${TASK_TITLE_MAX} characters.`;
  if (error.message.includes('tasks_description_check')) {
    return `Those details are too long: they can be up to ${TASK_DETAILS_MAX.toLocaleString()} characters.`;
  }
  return null;
}

function fail(error: { message: string; code?: string }, what = 'save to the cloud'): never {
  // P0001: one of our own messages from schema.sql, already in plain words.
  if (error.code === 'P0001') throw new Error(error.message);
  const long = tooLong(error);
  if (long) throw new Error(long);
  // PGRST204 = there's no such column.
  if (error.code === 'PGRST204' && error.message.includes('repeat')) {
    throw new Error('Tasks that repeat aren’t set up in the database yet. Run supabase/schema.sql again in Supabase’s SQL Editor.');
  }
  // 23503 = the task points at a user that no longer exists: the account was deleted while still logged in here.
  if (error.code === '23503' && supabase) {
    void signOutDeletedAccount(supabase);
    throw new Error('This account no longer exists, so you’ve been logged out.');
  }
  if (gotNoAnswer(error.message)) throw unreachable();
  throw new Error(`Couldn’t ${what}: ${error.message}`);
}

/** Supabase sends at most this many rows at a time: with more tasks, the newest would be missing. So a full page is asked on. */
const PAGE = 1000;

// completed_at and updated_at are set by a database trigger, so every device agrees on them.
function cloudTasks(client: NonNullable<typeof supabase>): TaskService {
  return {
    async list() {
      // The login ran out and can't be renewed (no internet just now): asked without one, the database takes you for a
      // stranger and answers "no tasks", which would empty the list.
      if (!loginIsFresh() && !(await client.auth.getSession()).data.session) throw new UnreachableError();
      // Row-level security already limits this to the logged-in user's tasks, plus the team tasks they gave
      // or were given. Those belong to Team mode, so they're left out here (filtered in the browser, which
      // also works on a database from before Team tasks, where the team_id column doesn't exist yet).
      const rows: TaskRow[] = [];
      for (;;) {
        const { data, error } = await client.from('tasks').select('*').order('created_at').order('id').range(rows.length, rows.length + PAGE - 1);
        if (error) fail(error, 'load your tasks');
        rows.push(...(data as TaskRow[]));
        if (data.length !== PAGE) return rows.filter((r) => !r.team_id).map(fromRow);
      }
    },

    async create(_userId, input, id) {
      // user_id defaults to the logged-in user in the database.
      const { data, error } = await client.from('tasks').insert({ ...toRow(input), id }).select().single();
      if (error?.code === '23505') return this.update(id, input); // it had arrived before, only the answer got lost
      if (error) fail(error);
      return fromRow(data as TaskRow);
    },

    async update(id, changes) {
      const { data, error } = await client.from('tasks').update(toRow(changes)).eq('id', id).select().single();
      if (error?.code === 'PGRST116') throw new TaskGoneError(); // (no such row)
      if (error) fail(error);
      return fromRow(data as TaskRow);
    },

    async removeMany(ids) {
      // In hundreds, so the web address stays short enough.
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await client.from('tasks').delete().in('id', ids.slice(i, i + 100));
        if (error) fail(error);
      }
    },
  };
}

export const taskService: TaskService = supabase ? cloudTasks(supabase) : localTasks;
