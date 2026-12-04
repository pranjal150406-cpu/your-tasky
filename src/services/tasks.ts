// Task storage. Async on purpose so a real API can be dropped in later.
import type { Task, TaskInput } from '../types';
import { newId, read, write } from './storage';

const TASKS_KEY = 'tasks';
const readAll = () => read<Task[]>(TASKS_KEY, []);

export const taskService = {
  async list(userId: string): Promise<Task[]> {
    return readAll().filter((t) => t.userId === userId);
  },

  async create(userId: string, input: TaskInput): Promise<Task> {
    const now = new Date().toISOString();
    const task: Task = {
      ...input,
      id: newId(),
      userId,
      completedAt: input.status === 'done' ? now : null,
      createdAt: now,
      updatedAt: now,
    };
    write(TASKS_KEY, [...readAll(), task]);
    return task;
  },

  async update(id: string, changes: Partial<TaskInput>): Promise<Task> {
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

  async remove(id: string): Promise<void> {
    write(
      TASKS_KEY,
      readAll().filter((t) => t.id !== id),
    );
  },
};
