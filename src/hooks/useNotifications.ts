import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UnreachableError } from '../services/internet';
import { notificationService, NotificationsMissingError } from '../services/notifications';
import { closePopUps } from '../services/push';
import { watchNotifications } from '../services/teamTasks';
import type { AppNotification } from '../types';
import { useUndoDelete } from './useUndoDelete';

/** New ones that come in quick succession (several messages at once) are loaded together. */
const RELOAD_DELAY_MS = 300;
/** Loads again every 5 minutes while the app is open, so "due soon" and "overdue" reminders show up by themselves.
 * (Your own reminders go off on time: useReminders loads the bell when one is due.) */
const EVERY_MS = 5 * 60 * 1000;

/** What the database is asked to clear: these (`ids`), or every one of these kinds (none: all), up to `upTo` (ISO). */
interface ClearWhat {
  ids?: string[];
  kinds?: string[] | null;
  upTo: string;
}
/** One press on Clear or on the bin, which Undo can still take back. */
interface Clearing {
  id: string;
  items: AppNotification[];
  what: ClearWhat;
}
/** When the newest of these came. */
const newest = (list: AppNotification[]) => list.reduce((t, n) => (n.createdAt > t ? n.createdAt : t), '');
/** The ones in these, by id, with when each came. */
const when = (list: Clearing[]) => new Map(list.flatMap((c) => c.items.map((n) => [n.id, n.createdAt] as const)));

export interface Notifications {
  /** The newest notifications, newest first (null until the first load; one that got no answer doesn't count). */
  items: AppNotification[] | null;
  /** How many you haven't read (all of them, not only the ones loaded). */
  unread: number;
  error: string;
  /** The database hasn't got notifications yet (schema.sql needs running again). */
  missing: boolean;
  /** Marks these read (or all, with no list): straight away here, then in the database. Their pop-ups here close. */
  markRead: (ids?: string[]) => void;
  /** Loads them again (e.g. when one of your reminders goes off: the database makes its notification then). */
  reload: () => Promise<void>;
  /**
   * Clears these off the list: one (Clear), or the ones a filter shows (the bin; with `kinds`, so the ones not loaded
   * go too, but not one that came in meanwhile). They go at once; the database hears it when the note's time is up.
   */
  clear: (shown: AppNotification[], sweep?: { kinds: string[] | null }) => void;
  /** The note about it: "3 notifications cleared" (null: nothing waits for its Undo). `n`: a new one each time. */
  cleared: { text: string; n: number } | null;
  /** Undo: all that the note is about comes back. */
  undoClear: () => void;
  /** Clears them for real now (the note's time is up, or something else takes its place). */
  finishClear: () => Promise<void>;
}

/**
 * The bell's notifications. Loads when the app opens, when you come back to the tab, and every 5 minutes.
 * In a team (`live`), new ones also arrive live: the database says when your notifications changed.
 */
export function useNotifications(userId: string, live: boolean): Notifications {
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState('');
  const [missing, setMissing] = useState(false);
  const latest = useRef(0); // only the newest load may update the list
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const reload = useCallback(async () => {
    if (!notificationService) return;
    const id = ++latest.current;
    try {
      const res = await notificationService.list();
      if (id !== latest.current) return;
      setItems(res.items);
      setUnread(res.unread);
      setError('');
      setMissing(false);
    } catch (err) {
      if (id !== latest.current) return;
      if (err instanceof NotificationsMissingError) {
        setMissing(true);
        setItems([]);
        setUnread(0);
        return;
      }
      setError(err instanceof Error ? err.message : 'Couldn’t load the notifications.');
      setItems((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, []);

  const reloadSoon = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void reload(), RELOAD_DELAY_MS);
  }, [reload]);

  useEffect(() => {
    if (!notificationService) return;
    setItems(null);
    setUnread(0);
    void reload();
    const onVisible = () => document.visibilityState === 'visible' && reloadSoon();
    document.addEventListener('visibilitychange', onVisible);
    const every = setInterval(() => document.visibilityState === 'visible' && void reload(), EVERY_MS);
    return () => {
      latest.current++; // a load still on its way is no longer wanted
      clearTimeout(timer.current);
      clearInterval(every);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, reload, reloadSoon]);

  useEffect(() => {
    if (!live || !notificationService) return;
    return watchNotifications(userId, reloadSoon, reloadSoon);
  }, [live, userId, reloadSoon]);

  const markRead = useCallback(
    (ids?: string[]) => {
      if (!notificationService) return;
      const wanted = ids ? new Set(ids) : null;
      const newlyRead = (itemsRef.current ?? []).filter((n) => !n.read && (!wanted || wanted.has(n.id))).length;
      setItems((prev) => prev?.map((n) => (!n.read && (!wanted || wanted.has(n.id)) ? { ...n, read: true } : n)) ?? prev);
      setUnread((u) => (wanted ? Math.max(0, u - newlyRead) : 0));
      void closePopUps(ids); // read here: their pop-ups on this device are done too
      notificationService.markRead(ids).then(
        () => undefined,
        (err: unknown) => {
          setError(err instanceof Error ? err.message : 'Couldn’t mark them read.');
          void reload(); // back to how the database has them
        },
      );
    },
    [reload],
  );

  // Cleared ones go at once, with "Notification cleared · Undo" at the bottom (asked by the user 27 Dec 2026), like a
  // deleted task. The next one cleared while the note is there joins it: Undo brings them all back.
  // `gone`: the ones out of sight, with when they came. One that comes again meanwhile (a repeating reminder: the same
  // line, with a new time) shows, and stays.
  const [gone, setGone] = useState<ReadonlyMap<string, string>>(() => new Map());
  const isGone = useCallback((n: AppNotification) => gone.get(n.id) === n.createdAt, [gone]);
  const showAgain = useCallback((list: Clearing[]) => {
    const back = when(list);
    setGone((prev) => new Map([...prev].filter(([id, at]) => back.get(id) !== at)));
  }, []);
  const { pending, join, undo, commit: finishClear } = useUndoDelete<Clearing>(
    async (list) => {
      // The single ones in one call.
      const single = list.filter((c) => c.what.ids);
      const calls = list.filter((c) => !c.what.ids).map((c) => c.what);
      if (single.length) calls.push({ ids: single.flatMap((c) => c.what.ids!), upTo: newest(single.flatMap((c) => c.items)) });
      try {
        await Promise.all(calls.map((what) => notificationService!.clear(what)));
      } catch (err) {
        showAgain(list);
        throw err;
      }
      const cleared = when(list);
      setItems((prev) => prev?.filter((n) => cleared.get(n.id) !== n.createdAt) ?? prev);
      await reload(); // the ones not loaded yet may come up now
      showAgain(list); // (they've left the list)
    },
    (err) => void reload().then(() => setError(err instanceof Error ? err.message : 'Couldn’t clear them.')),
  );
  const clear = useCallback(
    (shown: AppNotification[], sweep?: { kinds: string[] | null }) => {
      if (!notificationService || !shown.length) return;
      const upTo = newest(shown);
      const what: ClearWhat = sweep ? { kinds: sweep.kinds, upTo } : { ids: shown.map((n) => n.id), upTo };
      join([{ id: `${shown[0].id} ${upTo}`, items: shown, what }], (all) => {
        const n = all.reduce((sum, c) => sum + c.items.length, 0);
        return n === 1 ? 'Notification cleared' : `${n} notifications cleared`;
      });
      setGone((prev) => new Map([...prev, ...shown.map((n) => [n.id, n.createdAt] as const)]));
    },
    [join],
  );
  const undoClear = useCallback(() => showAgain(undo()), [showAgain, undo]);

  const shownItems = useMemo(() => (gone.size ? (items?.filter((n) => !isGone(n)) ?? null) : items), [items, gone, isGone]);
  const unreadGone = gone.size && items ? items.filter((n) => !n.read && isGone(n)).length : 0;
  const cleared = useMemo(() => pending && { text: pending.text, n: pending.n }, [pending]);

  return { items: shownItems, unread: Math.max(0, unread - unreadGone), error, missing, markRead, reload, clear, cleared, undoClear, finishClear };
}
