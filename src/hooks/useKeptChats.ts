import { useEffect, useRef } from 'react';
import { dmService } from '../services/dmChat';
import { answerOrOffline, hasInternet } from '../services/internet';
import { forgetOthers, keepReady } from '../services/openedChats';
import { taskChatService } from '../services/taskChat';
import type { ChatLast, DmChat, TeamTask } from '../types';
import { dmSeenBy, taskSeenBy } from './useTaskChat';

/** This many are kept ready: the ones with the newest messages. */
const CHATS = 20;
/** The page itself comes first. */
const LATER_MS = 3000;

/** The browser was told to save data ("Lite mode"): then nothing is loaded that nobody asked for. */
const savesData = () => Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData);

/**
 * Your newest chats are there without internet, also the ones you haven't opened on this device (asked by the user 28 Dec
 * 2026). A moment after the lists have come, the messages of those that have something new in them are loaded, quietly and
 * one after the other (and of the others once a day: services/openedChats.ts). `tasks`, `dms`: the lists as the server has
 * them (null: not here yet). `open`: the open chat, which looks after itself.
 */
export function useKeptChats(userId: string, tasks: TeamTask[] | null, dms: DmChat[] | null, open: string | null) {
  const openNow = useRef(open);
  useEffect(() => {
    openNow.current = open;
  });
  const had = useRef(new Map<string, string>()); // each one's newest message when it was looked at
  useEffect(() => {
    if (!tasks || !dms) return;
    forgetOthers(userId, 'task', tasks.map((t) => t.id));
    forgetOthers(userId, 'dm', dms.map((c) => c.id));
    let on = true;
    const load = async () => {
      const chats = [
        ...tasks.map((t) => ({
          id: t.id,
          last: t.chatLast,
          get: (last: ChatLast) => keepReady(userId, 'task', t.id, last, () => answerOrOffline(taskChatService!.list(t.id)), taskSeenBy(t, userId)),
        })),
        ...dms.map((c) => ({
          id: c.id,
          last: c.last,
          get: (last: ChatLast) => keepReady(userId, 'dm', c.id, last, () => answerOrOffline(dmService!.list(c.id)), dmSeenBy(userId)),
        })),
      ];
      const newest = chats.flatMap(({ id, last, get }) => (last ? [{ id, last, get }] : [])).sort((a, b) => b.last.at.localeCompare(a.last.at));
      for (const { id, last, get } of newest.slice(0, CHATS)) {
        if (!on || !hasInternet() || document.visibilityState !== 'visible') return;
        const now = JSON.stringify(last);
        if (id === openNow.current || had.current.get(id) === now) continue;
        try {
          await get(last);
          had.current.set(id, now);
        } catch {
          return; // (the next time the lists load)
        }
      }
    };
    const later = setTimeout(() => !savesData() && void load(), LATER_MS);
    return () => {
      on = false;
      clearTimeout(later);
    };
  }, [userId, tasks, dms]);
}
