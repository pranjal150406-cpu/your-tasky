import { read, write } from '../services/storage';
import type { TaskStatus } from '../types';

// Unticking a task puts it back to what it was before it was ticked (asked by the user 24 Dec 2026): a task that was
// In progress goes back to In progress, not To do. Kept in this browser (tm.beforeDone: task id → status), only for
// tasks that were In progress (To do is what unticking gives anyway); the newest 200 at most.
const KEY = 'beforeDone';
const MOST = 200;

/** A task is ticked (or marked done another way): note what it was. */
export function noteBeforeDone(taskId: string, status: TaskStatus): void {
  const all = read<Record<string, TaskStatus>>(KEY, {});
  delete all[taskId];
  if (status === 'in_progress') all[taskId] = status;
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - MOST))) delete all[old];
  write(KEY, all);
}

/** A task is unticked: what it goes back to (In progress if it was, else To do). Forgotten after that. */
export function statusBeforeDone(taskId: string): TaskStatus {
  const all = read<Record<string, TaskStatus>>(KEY, {});
  const was = all[taskId] === 'in_progress' ? 'in_progress' : 'todo';
  if (taskId in all) {
    delete all[taskId];
    write(KEY, all);
  }
  return was;
}
