import { useCallback, useEffect, useRef, useState } from 'react';
import { UnreachableError } from '../services/internet';
import { notificationService, NotificationsMissingError } from '../services/notifications';
import { closePopUps } from '../services/push';
import { watchNotifications } from '../services/teamTasks';
import type { AppNotification } from '../types';

/** New ones that come in quick succession (several messages at once) are loaded together. */
const RELOAD_DELAY_MS = 300;
/** Loads again every 5 minutes while the app is open, so "due soon" and "overdue" reminders show up by themselves.
 * (Your own reminders go off on time: useReminders loads the bell when one is due.) */
const EVERY_MS = 5 * 60 * 1000;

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
   * Clears these off the list: one (the ✕), or the ones a filter shows (the bin). They go straight away, then in
   * the database (`kinds`/`upTo`, so the ones not loaded go too, but not one that came in meanwhile).
   */
  clear: (shown: AppNotification[], what: { ids?: string[]; kinds?: string[] | null; upTo?: string | null }) => void;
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

  const clear = useCallback(
    (shown: AppNotification[], what: { ids?: string[]; kinds?: string[] | null; upTo?: string | null }) => {
      if (!notificationService || !shown.length) return;
      const gone = new Set(shown.map((n) => n.id));
      const unreadGone = shown.filter((n) => !n.read).length;
      setItems((prev) => prev?.filter((n) => !gone.has(n.id)) ?? prev);
      setUnread((u) => Math.max(0, u - unreadGone));
      notificationService.clear(what).then(
        () => void reload(), // the ones not loaded yet may come up now
        (err: unknown) => {
          void reload().then(() => setError(err instanceof Error ? err.message : 'Couldn’t clear them.'));
        },
      );
    },
    [reload],
  );

  return { items, unread, error, missing, markRead, reload, clear };
}
