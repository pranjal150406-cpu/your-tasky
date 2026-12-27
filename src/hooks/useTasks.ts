import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { checkInternet, hasInternet, UnreachableError } from '../services/internet';
import { loadSavedTasks, saveTasks } from '../services/savedTasks';
import { taskService } from '../services/tasks';
import type { Task, TaskInput } from '../types';
import { useInternet } from './useInternet';

/** A change shown at once, before the server has it (the server's own copy replaces it when it answers). */
function changedHere(task: Task, changes: Partial<TaskInput>): Task {
  const next: Task = { ...task, ...changes };
  if (changes.status !== undefined) {
    next.completedAt = changes.status === 'done' ? (task.completedAt ?? new Date().toISOString()) : null;
  }
  return next;
}

/** The same list as before (nothing changed on the server): keep the old one, so nothing redraws. */
const sameList = (a: Task[], b: Task[]) => a.length === b.length && a.every((t, i) => t.id === b[i].id && t.updatedAt === b[i].updatedAt);

/** How often the list is loaded again while the page is in sight (changes made on another device show up). */
const RELOAD_EVERY = 60_000;
/** The list hasn't come after this long: is there internet at all? (The browser itself waits for minutes.) */
const SLOW_MS = 4_000;

/**
 * Your own tasks. With no internet they're the copy kept on this device (services/savedTasks.ts), from `savedAt`: to
 * look at, not to change (the page sees to that). Once there's internet again, the list loads by itself.
 */
export function useTasks(userId: string) {
  const online = useInternet();
  // Opened with no internet: the copy shows at once.
  const [saved] = useState(() => (hasInternet() ? null : loadSavedTasks(userId)));
  const [tasks, setTasks] = useState<Task[]>(saved?.tasks ?? []);
  const [loading, setLoading] = useState(hasInternet);
  const [error, setError] = useState('');
  /** With no internet: when the tasks you see came from the server (null: this device has no copy yet). */
  const [savedAt, setSavedAt] = useState<number | null>(saved?.at ?? null);
  const loadedAt = useRef<number | null>(saved?.at ?? null);
  // The tasks as they are now (for putting one back when a change fails).
  const current = useRef(tasks);
  // Changes made here so far, and how many are still on their way to the server: a list loaded meanwhile may not
  // have them yet (it would undo them on the screen for a moment), so it isn't used.
  const changes = useRef(0);
  const sending = useRef(0);
  // Each task's newest change (its number): only the answer to that one is shown (one tick, then untick at once:
  // the first answer comes back after the second change and would undo it on the screen for a moment).
  const newest = useRef(new Map<string, number>());

  // The copy on this device follows the list: also what you change here, once the server has it. (Not after this page
  // went away: logged out, the copy is gone, and an answer that comes later mustn't bring it back.)
  const away = useRef(false);
  useEffect(() => {
    away.current = false;
    return () => {
      away.current = true;
    };
  }, []);
  const keepCopy = useCallback(() => {
    if (loadedAt.current === null || sending.current > 0 || away.current || !hasInternet()) return;
    saveTasks(userId, current.current, loadedAt.current);
  }, [userId]);
  useEffect(() => {
    current.current = tasks;
    keepCopy();
  }, [tasks, keepCopy]);

  // No internet (any more). A layout effect, so the page never shows "no internet" without the tasks.
  useLayoutEffect(() => {
    if (online) return;
    if (loadedAt.current === null) {
      const copy = loadSavedTasks(userId);
      if (copy) {
        loadedAt.current = copy.at;
        setTasks(copy.tasks);
      }
    }
    setSavedAt(loadedAt.current);
    setLoading(false);
  }, [online, userId]);

  useEffect(() => {
    if (!online) return; // (when there's internet again, this runs again)
    if (loadedAt.current === null) setLoading(true);
    let active = true;
    let loadingNow = false;
    let lastLoad = 0;
    let secondTry = false;
    const load = () => {
      if (loadingNow) return;
      loadingNow = true;
      lastLoad = Date.now();
      const at = changes.current;
      const slow = setTimeout(() => void checkInternet(), SLOW_MS);
      const done = () => {
        clearTimeout(slow);
        loadingNow = false;
      };
      taskService.list(userId).then(
        (list) => {
          done();
          if (!hasInternet()) void checkInternet(); // (an answer after all, just very late: there is internet)
          if (!active) return;
          secondTry = false;
          loadedAt.current = Date.now();
          if (changes.current === at && sending.current === 0) {
            setTasks((prev) => (sameList(prev, list) ? prev : list));
            saveTasks(userId, list, loadedAt.current); // (also when nothing changed: then the copy is of now)
          }
          setError('');
          setLoading(false);
        },
        async (err: unknown) => {
          done();
          if (err instanceof UnreachableError) {
            // No internet: the copy takes over (above). Only a short gap: once more, before the page says anything.
            await checkInternet();
            if (!active || !hasInternet()) return;
            if (!secondTry) {
              secondTry = true;
              return load();
            }
          }
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Couldn’t load your tasks.');
          setLoading(false);
        },
      );
    };
    load();
    // Changes made on another device show up (asked by the user 24 Dec 2026): the list is loaded again when you come
    // back to the tab or the app, when you click back into the window (say, beside another one on a computer), and
    // every minute while it's in sight. (Coming back fires both "visible" and "focus": once is enough, hence 5 s.)
    const again = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastLoad > 5_000) load();
    };
    const every = setInterval(again, RELOAD_EVERY);
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again);
    return () => {
      active = false;
      clearInterval(every);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [userId, online, keepCopy]);

  const createTask = useCallback(
    async (input: TaskInput) => {
      changes.current++;
      sending.current++;
      try {
        const task = await taskService.create(userId, input);
        setTasks((prev) => [...prev, task]);
        return task;
      } finally {
        sending.current--;
      }
    },
    [userId],
  );

  // Shown at once (the tick on a card doesn't wait for the server, asked by the user 24 Dec 2026); if the server
  // refuses, the task goes back to how it was, and the error is thrown (the page shows it).
  const updateTask = useCallback(async (id: string, change: Partial<TaskInput>) => {
    const n = ++changes.current;
    newest.current.set(id, n);
    const before = current.current.find((t) => t.id === id);
    if (before) setTasks((prev) => prev.map((t) => (t.id === id ? changedHere(t, change) : t)));
    sending.current++;
    try {
      const task = await taskService.update(id, change);
      if (newest.current.get(id) === n) setTasks((prev) => prev.map((t) => (t.id === id ? task : t)));
    } catch (err) {
      if (newest.current.get(id) === n && before) setTasks((prev) => prev.map((t) => (t.id === id ? before : t)));
      throw err;
    } finally {
      sending.current--;
      if (newest.current.get(id) === n) newest.current.delete(id);
    }
  }, []);

  // Gone from the list at once (the page has already said "Deleted", with Undo); if the server refuses, they come
  // back, and the error is thrown (the page shows it).
  const deleteTasks = useCallback(async (ids: string[]) => {
    const gone = new Set(ids);
    const before = current.current.filter((t) => gone.has(t.id));
    changes.current++;
    setTasks((prev) => prev.filter((t) => !gone.has(t.id)));
    sending.current++;
    try {
      await taskService.removeMany(ids);
    } catch (err) {
      setTasks((prev) => [...prev, ...before.filter((t) => !prev.some((p) => p.id === t.id))]);
      throw err;
    } finally {
      sending.current--;
      keepCopy(); // (they left the list before the server answered: nothing changes on the page now)
    }
  }, [keepCopy]);

  return { tasks, loading, error, setError, savedAt: online ? null : savedAt, createTask, updateTask, deleteTasks };
}
