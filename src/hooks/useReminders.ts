import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UnreachableError } from '../services/internet';
import { reminderService, RemindersMissingError } from '../services/reminders';
import { watchReminders } from '../services/teamTasks';
import type { Reminder } from '../types';
import { nextFire } from '../utils/reminders';

/** Changes that come in quick succession ("Add to all my tasks", several devices) are loaded together. */
const RELOAD_DELAY_MS = 300;
/** The timer looks at the clock at least this often, so a computer waking from sleep catches up within it. */
const CHECK_MS = 30_000;
/** Without a live connection: load them again this often (a first reminder set on another device). */
const EVERY_MS = 5 * 60 * 1000;

export interface Reminders {
  /** All your reminders, the soonest first (null until the first load; one that got no answer doesn't count). */
  list: Reminder[] | null;
  /** The same, by task. */
  byTask: ReadonlyMap<string, Reminder[]>;
  error: string;
  /** The database hasn't got reminders yet (schema.sql needs running again). */
  missing: boolean;
  reload: () => Promise<void>;
}

/**
 * Your reminders (Personal mode), loaded when the app opens and when you come back to the tab. Live (changed on any
 * of your devices) while you have some, or `live` (you're in a team: the app is connected anyway); with none, it
 * looks every 5 minutes instead, so someone in no team with no reminders needs no live connection.
 * While the app is open it keeps a timer for the next one; when its time comes it calls `onDue`, which loads the
 * bell: the database makes the reminder's notification then.
 */
export function useReminders(userId: string, onDue: () => void, live: boolean): Reminders {
  const [list, setList] = useState<Reminder[] | null>(null);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const latest = useRef(0); // only the newest load may update the list
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onDueRef = useRef(onDue);
  useEffect(() => {
    onDueRef.current = onDue;
  });

  const reload = useCallback(async () => {
    if (!reminderService) return;
    const id = ++latest.current;
    try {
      const rows = await reminderService.list();
      if (id !== latest.current) return;
      setList(rows);
      setError('');
      setMissing(false);
    } catch (err) {
      if (id !== latest.current) return;
      if (err instanceof RemindersMissingError) {
        setMissing(true);
        setList([]);
        return;
      }
      setError(err instanceof Error ? err.message : 'Couldn’t load your reminders.');
      setList((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, []);

  const reloadSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void reload(), RELOAD_DELAY_MS);
  }, [reload]);

  useEffect(() => {
    if (!reminderService) return;
    setList(null);
    void reload();
    const onVisible = () => document.visibilityState === 'visible' && reloadSoon();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current++; // a load still on its way is no longer wanted
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, reload, reloadSoon]);

  // Live while you have reminders (or are in a team); otherwise a look every 5 minutes.
  const listen = live || (list?.length ?? 0) > 0;
  useEffect(() => {
    if (!reminderService) return;
    if (listen) return watchReminders(userId, reloadSoon, reloadSoon);
    const every = setInterval(() => void reload(), EVERY_MS);
    return () => clearInterval(every);
  }, [listen, userId, reload, reloadSoon]);

  // The timer: wait for the next reminder (looking at the clock every 30 s at least, as timers stop while a
  // computer sleeps), then tell the page. `checked` is when we last looked: everything after it is new. A repeating
  // one has a next time again after each (nextFire), so it keeps the timer going.
  useEffect(() => {
    if (!list) return;
    let checked = Date.now();
    let wait: ReturnType<typeof setTimeout>;
    const soonest = (after: number) =>
      list.reduce<number | null>((best, r) => {
        const t = nextFire(r, after);
        return t !== null && (best === null || t < best) ? t : best;
      }, null);
    const plan = () => {
      const next = soonest(checked);
      if (next === null) return;
      wait = setTimeout(look, Math.min(Math.max(next - Date.now(), 0) + 250, CHECK_MS));
    };
    const look = () => {
      const now = Date.now();
      const next = soonest(checked);
      checked = now;
      if (next !== null && next <= now) onDueRef.current();
      plan();
    };
    plan();
    return () => clearTimeout(wait);
  }, [list]);

  const byTask = useMemo(() => {
    const map = new Map<string, Reminder[]>();
    for (const r of list ?? []) {
      const forTask = map.get(r.taskId);
      if (forTask) forTask.push(r);
      else map.set(r.taskId, [r]);
    }
    return map;
  }, [list]);

  return { list, byTask, error, missing, reload };
}
