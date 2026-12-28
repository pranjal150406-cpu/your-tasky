import { useEffect, useState } from 'react';
import { savedList, saveList, type SavedLists } from '../services/savedChats';
import { useInternet } from './useInternet';

/**
 * One of the lists the chats need (your teams, the tasks given in them, your personal chats): as the server said last
 * (`live`), or with no internet, if it hasn't said anything yet, the one kept on this device (asked by the user 28 Dec 2026).
 * That one stays until the newest is there, so nothing blinks once you're back online. `onlyKept`: it's that one, so what
 * isn't in it may be there all the same.
 */
export function useKept<K extends keyof SavedLists>(userId: string, which: K, live: SavedLists[K] | null): { list: SavedLists[K] | null; onlyKept: boolean } {
  const online = useInternet();
  const [kept, setKept] = useState<{ of: string; list: SavedLists[K] | null } | null>(null);
  if (!online && !live && kept?.of !== userId) setKept({ of: userId, list: savedList(userId, which) });
  useEffect(() => {
    if (live) saveList(userId, which, live);
  }, [userId, which, live]);
  const list = live ?? (kept?.of === userId ? kept.list : null);
  return { list, onlyKept: !live && list !== null };
}
