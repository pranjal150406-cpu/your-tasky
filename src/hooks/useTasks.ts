import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { answerOrOffline, checkInternet, hasInternet, UnreachableError } from '../services/internet';
import { loadSavedTasks, saveTasks } from '../services/savedTasks';
import { newId } from '../services/storage';
import { TaskGoneError, taskService } from '../services/tasks';
import { addChange, addDeleted, addMade, changed, countOf, loadWaiting, onWaitingChange, sendWaiting, withWaiting } from '../services/waiting';
import type { Task, TaskInput } from '../types';
import { useInternet } from './useInternet';
import { useSteady } from './useShapes';

/** The same list as before (nothing changed on the server): keep the old one, so nothing redraws. */
const sameList = (a: Task[], b: Task[]) => a.length === b.length && a.every((t, i) => t.id === b[i].id && t.updatedAt === b[i].updatedAt);

/** How often the list is loaded again while the page is in sight (changes made on another device show up). */
const RELOAD_EVERY = 60_000;
/** The list hasn't come after this long: is there internet at all? (The browser itself waits for minutes.) */
const SLOW_MS = 4_000;
/** The page says from when its tasks are if they're older than this, and the newest aren't there after this moment. */
const OLD_MS = 2 * 60_000;
const MOMENT_MS = 1_000;

/**
 * Your own tasks. The copy kept on this device (services/savedTasks.ts) shows at once, as on slow internet the newest take
 * seconds (asked by the user 28 Dec 2026). Once those are there, only what's different changes (`beforeNews` is called just
 * before, so the page can let the cards move). Until then you can use the page as always; `old` says from when the tasks
 * are, if that matters.
 * With no internet they stay the copy, from `savedAt`. What you change then waits on this device (services/waiting.ts;
 * `waiting`: how many), and shows on top of the copy. Once there's internet again, the list loads and the changes are sent,
 * by itself (`sent`).
 */
export function useTasks(userId: string, beforeNews: () => void) {
  const online = useInternet();
  const [saved] = useState(() => loadSavedTasks(userId));
  // What the server last said (and changes on their way there). What waits for the internet is put on top of it: `shown`.
  const [tasks, setTasks] = useState<Task[]>(saved?.tasks ?? []);
  const [waiting, setWaiting] = useState(() => loadWaiting(userId));
  const shown = useMemo(() => withWaiting(tasks, waiting), [tasks, waiting]);
  const shownNow = useRef(shown);
  useLayoutEffect(() => {
    shownNow.current = shown;
  }, [shown]);
  /** What was just sent, after having waited: how many changes (a new `n` each time). */
  const [sent, setSent] = useState<{ count: number; n: number } | null>(null);
  // (A copy without any tasks: "No tasks yet" may be wrong by now, so the page waits for the list.)
  const [loading, setLoading] = useState(() => hasInternet() && !saved?.tasks.length);
  /** Only this device's copy so far: the server hasn't answered yet since the page opened. */
  const [onlyCopy, setOnlyCopy] = useState(true);
  /** The tasks are of a while ago. `coming`: the newest are on their way (else they couldn't be loaded). */
  const [old, setOld] = useState<{ at: number; coming: boolean } | null>(null);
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
  // The same for each field (`<task id> <field>`): if several changes get no answer, the newest one of a field waits.
  const newestOf = useRef(new Map<string, number>());
  // A list that couldn't be used, as a change was on its way: it's loaded again once that has arrived.
  const loadThen = useRef<(() => void) | null>(null);
  const arrived = useCallback(() => {
    if (--sending.current > 0) return;
    loadThen.current?.();
    loadThen.current = null;
  }, []);
  const beforeNewsRef = useRef(beforeNews);
  useEffect(() => {
    beforeNewsRef.current = beforeNews;
  });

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
    if (tasks !== saved?.tasks) keepCopy();
  }, [tasks, saved, keepCopy]);

  // Sends what waits here. Each one's answer goes into the list in the same moment as it stops waiting, so nothing blinks.
  const flushing = useRef(false);
  const flush = useCallback(async () => {
    if (flushing.current || away.current || !hasInternet() || !loadWaiting(userId).length) return;
    flushing.current = true;
    sending.current++;
    try {
      const result = await sendWaiting(userId, (id, task) => {
        changes.current++;
        setTasks((prev) => {
          if (!task) return prev.filter((t) => t.id !== id);
          return prev.some((t) => t.id === id) ? prev.map((t) => (t.id === id ? task : t)) : [...prev, task];
        });
      });
      if (away.current || !result) return;
      if (result.sent) setSent((s) => ({ count: result.sent, n: (s?.n ?? 0) + 1 }));
      if (result.problems.length) setError(result.problems.join(' '));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      flushing.current = false;
      arrived();
      keepCopy();
    }
  }, [userId, arrived, keepCopy]);

  // The list of what waits changed: here, or in another tab. When another tab has sent some, the list loads first: taken
  // off before, a new task would be gone from the page for a moment.
  const loadNow = useRef<(() => void) | null>(null);
  useEffect(
    () =>
      onWaitingChange(userId, (otherTab) => {
        const now = loadWaiting(userId);
        if (otherTab && hasInternet() && loadNow.current) loadNow.current();
        else setWaiting(now);
      }),
    [userId],
  );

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
    setOld(null); // (the bar along the top says it)
    setLoading(false);
  }, [online, userId]);

  useEffect(() => {
    if (!online) return; // (when there's internet again, this runs again)
    if (loadedAt.current === null) setLoading(true);
    let active = true;
    let loadingNow = false;
    let lastLoad = 0;
    let secondTry = false;
    let onceMore = false; // (asked for while one was on its way, which may not have it yet)
    let problem = ''; // why the list couldn't be loaded
    /** `afterChange`: once more, right after a change made here. */
    const load = (afterChange = false) => {
      if (loadingNow) return;
      loadingNow = true;
      lastLoad = Date.now();
      const at = changes.current;
      const slow = setTimeout(() => void checkInternet(), SLOW_MS);
      const from = loadedAt.current;
      const sayFrom = (coming: boolean) => active && setOld(from !== null && Date.now() - from > OLD_MS ? { at: from, coming } : null);
      const moment = setTimeout(() => sayFrom(true), MOMENT_MS);
      const done = () => {
        clearTimeout(slow);
        clearTimeout(moment);
        loadingNow = false;
        if (onceMore && active) {
          onceMore = false;
          load();
        }
      };
      taskService.list(userId).then(
        (list) => {
          done();
          if (!hasInternet()) void checkInternet(); // (an answer after all, just very late: there is internet)
          if (!active) return;
          secondTry = false;
          // The page's message goes, but not one about a change made here meanwhile: that's still to be read.
          const changedHere = changes.current !== at;
          setError((message) => ((afterChange || changedHere) && message !== problem ? message : ''));
          // Something was changed here meanwhile, which this list may not have yet: once more, when that has arrived.
          if (sending.current > 0) {
            loadThen.current = () => load(true);
            return;
          }
          if (changedHere) return load(true);
          loadedAt.current = Date.now();
          if (!sameList(current.current, list)) beforeNewsRef.current();
          setTasks((prev) => (sameList(prev, list) ? prev : list));
          saveTasks(userId, list, loadedAt.current); // (also when nothing changed: then the copy is of now)
          if (!loadingNow) setWaiting(loadWaiting(userId)); // (loading once more? then after that one)
          setOld(null);
          setOnlyCopy(false);
          setLoading(false);
          void flush();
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
          problem = err instanceof Error ? err.message : 'Couldn’t load your tasks.';
          setError(problem);
          sayFrom(false);
          setOnlyCopy(false); // (it gets no newer for now)
          setLoading(false);
        },
      );
    };
    load();
    loadNow.current = () => {
      if (loadingNow) onceMore = true;
      else load();
    };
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
      loadNow.current = null;
      loadThen.current = null;
      clearInterval(every);
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
    };
  }, [userId, online, keepCopy, flush]);

  /** It has to wait for the internet: there is none, or an earlier change to the same task still waits (first that one). */
  const mustWait = useCallback((id: string) => !hasInternet() || loadWaiting(userId).some((w) => w.id === id), [userId]);

  const createTask = useCallback(
    async (input: TaskInput) => {
      const id = newId();
      if (!hasInternet()) return addMade(userId, id, input, false);
      changes.current++;
      sending.current++;
      try {
        const task = await answerOrOffline(taskService.create(userId, input, id));
        setTasks((prev) => (prev.some((t) => t.id === id) ? prev : [...prev, task]));
        return task;
      } catch (err) {
        if (!(err instanceof UnreachableError)) throw err;
        return addMade(userId, id, input, true); // no answer: it's sent (again) later
      } finally {
        arrived();
      }
    },
    [userId, arrived],
  );

  // Shown at once (the tick on a card doesn't wait for the server, asked by the user 24 Dec 2026); if the server
  // refuses, the task goes back to how it was (deleted on another device: it goes here too), and the error is thrown (the
  // page shows it). No answer: it waits.
  const updateTask = useCallback(
    async (id: string, change: Partial<TaskInput>) => {
      const seen = shownNow.current.find((t) => t.id === id);
      if (seen && mustWait(id)) {
        addChange(userId, seen, change);
        void flush();
        return;
      }
      const n = ++changes.current;
      newest.current.set(id, n);
      const fields = Object.keys(change) as (keyof TaskInput)[];
      for (const f of fields) newestOf.current.set(`${id} ${f}`, n);
      const before = current.current.find((t) => t.id === id);
      if (before) setTasks((prev) => prev.map((t) => (t.id === id ? changed(t, change) : t)));
      sending.current++;
      try {
        const task = await answerOrOffline(taskService.update(id, change));
        if (newest.current.get(id) === n) setTasks((prev) => prev.map((t) => (t.id === id ? task : t)));
      } catch (err) {
        const waits = err instanceof UnreachableError && before;
        // (Not what was changed again since: that change is the one that counts, whether it arrived or waits.)
        if (waits) addChange(userId, before, Object.fromEntries(fields.filter((f) => newestOf.current.get(`${id} ${f}`) === n).map((f) => [f, change[f]])), true);
        if (err instanceof TaskGoneError) setTasks((prev) => prev.filter((t) => t.id !== id));
        else if (newest.current.get(id) === n && before) setTasks((prev) => prev.map((t) => (t.id === id ? before : t)));
        if (!waits) throw err;
      } finally {
        arrived();
        if (newest.current.get(id) === n) newest.current.delete(id);
        for (const f of fields) if (newestOf.current.get(`${id} ${f}`) === n) newestOf.current.delete(`${id} ${f}`);
      }
    },
    [userId, mustWait, flush, arrived],
  );

  // A repeating task is ticked: its finished copy (utils/repeat.ts) shows at once, like the task's own change. If the
  // server refuses, it goes again, and the error is thrown. No answer: it waits, as part of that change.
  const making = useRef(new Map<string, Promise<unknown>>()); // (the ones on their way)
  const addFinished = useCallback(
    async (id: string, input: TaskInput) => {
      if (mustWait(id)) {
        addMade(userId, id, input, false, true);
        void flush();
        return;
      }
      const at = new Date().toISOString();
      changes.current++;
      setTasks((prev) => [...prev.filter((t) => t.id !== id), { ...input, id, userId, completedAt: at, createdAt: at, updatedAt: at }]);
      sending.current++;
      const answer = answerOrOffline(taskService.create(userId, input, id));
      making.current.set(id, answer.catch(() => undefined));
      try {
        const task = await answer;
        setTasks((prev) => prev.map((t) => (t.id === id ? task : t)));
      } catch (err) {
        setTasks((prev) => prev.filter((t) => t.id !== id));
        if (!(err instanceof UnreachableError)) throw err;
        addMade(userId, id, input, true, true);
      } finally {
        making.current.delete(id);
        arrived();
      }
    },
    [userId, mustWait, flush, arrived],
  );

  // Gone from the list at once (the page has already said "Deleted", with Undo); if the server refuses, they come
  // back, and the error is thrown (the page shows it). No answer: they stay gone, and that's sent later.
  // `copy`: the finished copy of a repeating task whose tick is taken back.
  const deleteTasks = useCallback(
    async (list: Task[], copy = false) => {
      // Taken back at once, while the copy is still on its way: that has to arrive first, or it would come after this.
      const coming = list.flatMap((t) => making.current.get(t.id) ?? []);
      if (coming.length) {
        setTasks((prev) => prev.filter((t) => !list.some((x) => x.id === t.id)));
        await Promise.all(coming);
      }
      const later = list.filter((t) => mustWait(t.id));
      if (later.length) {
        addDeleted(userId, later, copy);
        void flush();
      }
      const direct = list.filter((t) => !later.includes(t));
      if (!direct.length) return;
      const gone = new Set(direct.map((t) => t.id));
      const before = current.current.filter((t) => gone.has(t.id));
      changes.current++;
      setTasks((prev) => prev.filter((t) => !gone.has(t.id)));
      sending.current++;
      try {
        await answerOrOffline(taskService.removeMany([...gone]));
      } catch (err) {
        if (err instanceof UnreachableError) return addDeleted(userId, direct, copy);
        setTasks((prev) => [...prev, ...before.filter((t) => !prev.some((p) => p.id === t.id))]);
        throw err;
      } finally {
        arrived();
        keepCopy(); // (they left the list before the server answered: nothing changes on the page now)
      }
    },
    [userId, mustWait, flush, keepCopy, arrived],
  );

  return {
    tasks: shown,
    waiting: countOf(waiting),
    sent,
    loading: !useSteady(loading ? null : true),
    onlyCopy: online && onlyCopy,
    old: online && !loading ? old : null,
    error,
    setError,
    savedAt: online ? null : savedAt,
    createTask,
    updateTask,
    addFinished,
    deleteTasks,
  };
}
