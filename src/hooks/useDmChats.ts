import { useCallback, useEffect, useRef, useState } from 'react';
import { dmService } from '../services/dmChat';
import { UnreachableError, whyNotLoaded } from '../services/internet';
import { forgetOpened } from '../services/openedChats';
import { watchDms } from '../services/teamTasks';
import type { DmChat } from '../types';
import { useKept } from './useKept';
import { useSteady } from './useShapes';

/** Messages that come in quick succession are loaded together. */
const RELOAD_DELAY_MS = 250;

/**
 * Your personal chats, newest message first, with how many messages you haven't read in each. Loads while you're
 * in at least one team (`enabled`), in Personal mode too, so the numbers in the sidebar are ready. Stays up to
 * date by itself (a new message, read on another device, files) and loads again when you come back to the tab.
 * `chats` is null until the first load finishes (one that got no answer doesn't count). With no internet it's the list
 * kept on this device (`onlyKept`).
 */
export function useDmChats(userId: string, enabled: boolean) {
  const [chats, setChats] = useState<DmChat[] | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0); // only the newest load may update the list
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Chats you deleted (here, or on another device): when the open one leaves the list, it closes without a note.
  const deleted = useRef(new Set<string>());
  const markDeleted = useCallback((id: string) => {
    deleted.current.add(id);
    forgetOpened('dm', id); // (if they write to you again, what was in it before doesn't come back)
  }, []);

  const reload = useCallback(async () => {
    if (!dmService) return;
    const id = ++latest.current;
    try {
      const list = await dmService.chats();
      if (id !== latest.current) return;
      setChats(list);
      setError('');
    } catch (err) {
      const why = await whyNotLoaded(err, 'Couldn’t load your chats.');
      if (id !== latest.current) return;
      setError(why);
      setChats((prev) => prev ?? (err instanceof UnreachableError ? null : []));
    }
  }, []);

  useEffect(() => {
    if (!enabled || !dmService) {
      latest.current++; // a load still on its way is no longer wanted
      setChats(null);
      return;
    }
    void reload();
    const reloadSoon = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), RELOAD_DELAY_MS);
    };
    const onVisible = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', onVisible);
    const stopWatching = watchDms(userId, {
      onDm: reloadSoon,
      onDmChanged: reloadSoon,
      onDmGone: markDeleted,
      onResync: reloadSoon,
    });
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
      stopWatching();
    };
  }, [enabled, userId, reload, markDeleted]);

  /** You deleted this chat (here: markDeleted, or on another device). */
  const wasDeleted = useCallback((id: string) => deleted.current.has(id), []);

  const { list, onlyKept } = useKept(userId, 'dms', chats);
  return { chats: useSteady(list), onlyKept, error, reload, wasDeleted, markDeleted };
}
