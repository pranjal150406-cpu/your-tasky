// A copy of your own tasks on this device, so Personal opens with no internet too (asked by the user 27 Dec 2026), and at
// once on slow internet, while the newest are on their way (28 Dec 2026). It follows the list on the page. Gone once
// nobody is logged in here (AuthContext): the next person at this computer shouldn't find them. Team has no copy: old
// chats and steps could mislead you, so it needs internet.
// (Without cloud accounts the tasks themselves are in this browser: services/tasks.ts.)
import type { Task } from '../types';
import { read, remove, write } from './storage';
import { supabase } from './supabase';

interface SavedTasks {
  /** When they came from the server (ms). */
  at: number;
  tasks: Task[];
}

const KEY = 'savedTasks.';
/**
 * The longest it can be, in characters. A browser gives a site room for some 2.5 to 5 million, and the app needs a bit
 * of that for other things. That's a few thousand tasks; with more, the oldest finished ones aren't kept.
 */
const MAX_LENGTH = 1_000_000;

export function loadSavedTasks(userId: string): SavedTasks | null {
  const saved = read<SavedTasks | null>(KEY + userId, null);
  return saved && Array.isArray(saved.tasks) ? saved : null;
}

/** The ones there's room for: first what's still to do, then the newest finished ones. In the same order as before. */
function fitting(tasks: Task[]): Task[] {
  if (JSON.stringify(tasks).length <= MAX_LENGTH) return tasks;
  const first = [...tasks].sort(
    (a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.updatedAt < b.updatedAt ? 1 : -1),
  );
  const keep = new Set<string>();
  let length = 0;
  for (const task of first) {
    length += JSON.stringify(task).length + 1;
    if (length > MAX_LENGTH) break;
    keep.add(task.id);
  }
  return tasks.filter((t) => keep.has(t.id));
}

export function saveTasks(userId: string, tasks: Task[], at: number): void {
  if (!supabase) return;
  try {
    write(KEY + userId, { at, tasks: fitting(tasks) } satisfies SavedTasks);
  } catch {
    // The browser's storage is full or off: the copy from before stays, and says itself how old it is.
  }
}

/** Every account's (there's normally one at most). */
export function forgetSavedTasks(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(`tm.${KEY}`)) remove(key.slice('tm.'.length));
    }
  } catch {
    // Storage is off: then nothing was kept either.
  }
}
