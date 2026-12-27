import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/** Tasks just deleted here, which Undo can still bring back. */
export interface PendingDelete<T extends { id: string }> {
  tasks: T[];
  /** What the note says: Deleted “Buy milk”, Deleted 3 completed tasks. */
  text: string;
  /** A new number for each delete. */
  n: number;
}

/**
 * Delete with Undo, instead of asking "Are you sure?" first (asked by the user 24 Dec 2026).
 *
 * `remove` takes the tasks off the page at once (`hidden`), but they're only deleted for real by `commit`: when the
 * note's time is up, when something else is deleted (or another note takes its place), when the app goes to the
 * background or closes, and before logging out. Until then `undo` brings them back, as they were (nothing was sent).
 * `deleteTasks` gets the tasks themselves: a team task is deleted one way or another, by who you are and where it is.
 */
export function useUndoDelete<T extends { id: string }>(deleteTasks: (tasks: T[]) => Promise<void>, onError: (err: unknown) => void) {
  const [pending, setPending] = useState<PendingDelete<T> | null>(null);
  // The same, at once (two deletes can come before the page draws again).
  const now = useRef<PendingDelete<T> | null>(null);
  const count = useRef(0);
  const deleteRef = useRef(deleteTasks);
  const errorRef = useRef(onError);
  useEffect(() => {
    deleteRef.current = deleteTasks;
    errorRef.current = onError;
  });

  /** Deletes the waiting ones for real (gone from the list in the same moment, so they don't flash back). */
  const commit = useCallback(async () => {
    const p = now.current;
    if (!p) return;
    now.current = null;
    setPending(null);
    try {
      await deleteRef.current(p.tasks);
    } catch (err) {
      errorRef.current(err); // (they're back on the list: the server still has them)
    }
  }, []);

  const remove = useCallback(
    (tasks: T[], text: string) => {
      void commit(); // the one before can't be undone any more: its note goes
      const p = { tasks, text, n: ++count.current };
      now.current = p;
      setPending(p);
    },
    [commit],
  );

  /** Like `remove`, but what's waiting already waits on, together with these: one note, and Undo brings all back. */
  const join = useCallback((tasks: T[], text: (all: T[]) => string) => {
    const all = [...(now.current?.tasks ?? []), ...tasks];
    const p = { tasks: all, text: text(all), n: ++count.current };
    now.current = p;
    setPending(p);
  }, []);

  /** Returns what came back. */
  const undo = useCallback(() => {
    const back = now.current?.tasks ?? [];
    now.current = null;
    setPending(null);
    return back;
  }, []);

  // The app goes to the background, or the page closes: deleted now, not left waiting on a note no one sees.
  // (Also when this page goes away: logging out.)
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === 'hidden') void commit();
    };
    const closing = () => void commit();
    document.addEventListener('visibilitychange', away);
    window.addEventListener('pagehide', closing);
    return () => {
      document.removeEventListener('visibilitychange', away);
      window.removeEventListener('pagehide', closing);
      void commit();
    };
  }, [commit]);

  const hidden = useMemo(() => new Set(pending?.tasks.map((t) => t.id)), [pending]);
  return { pending, hidden, remove, join, undo, commit };
}
