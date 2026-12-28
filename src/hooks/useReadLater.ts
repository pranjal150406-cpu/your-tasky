import { useEffect, useMemo, useRef, useState } from 'react';
import { dmService } from '../services/dmChat';
import { openedChat } from '../services/openedChats';
import { taskChatService } from '../services/taskChat';
import type { DmChat, TeamTask } from '../types';
import { useInternet } from './useInternet';

interface Lists {
  tasks: TeamTask[] | null;
  dms: DmChat[] | null;
}

/**
 * Chats you read without internet (asked by the user 28 Dec 2026): the red number on them goes at once, and the server hears
 * it when you're back online. Not if something newer has come in meanwhile: that's still to be read, so the number is there
 * again. Gives back the lists with those numbers gone. `known`: they came from the server (not from this device).
 */
export function useReadLater(userId: string, { tasks, dms }: Lists, known: boolean, open: string | null, reloadTasks: () => Promise<void>, reloadDms: () => Promise<void>): Lists {
  const online = useInternet();
  // The task's or the chat's id, and when the newest message you read in it was sent.
  const [read, setRead] = useState<ReadonlyMap<string, string>>(() => new Map());
  const task = tasks?.find((t) => t.id === open);
  const dm = dms?.find((c) => c.id === open);
  const at = !online && open ? (task ? task.chatUnread && task.chatLast?.at : dm?.unread && dm.last?.at) : null;
  useEffect(() => {
    if (!open || !at) return;
    const here = openedChat(userId, task ? 'task' : 'dm', open)?.messages.at(-1)?.createdAt === at; // (or you see that it isn't on this device)
    if (here) setRead((prev) => new Map(prev).set(open, at));
  }, [userId, open, at, Boolean(task)]);

  const before = useRef<Lists>({ tasks: null, dms: null }); // the lists as they were without internet
  const telling = useRef(false);
  useEffect(() => {
    if (!online) before.current = { tasks, dms };
    // First both lists have to come from the server again: only they know whether something newer has come in.
    if (!online || telling.current || !known || !read.size || tasks === before.current.tasks || dms === before.current.dms) return;
    const tell: Promise<void>[] = [];
    for (const [id, upTo] of read) {
      const t = tasks?.find((x) => x.id === id);
      const c = dms?.find((x) => x.id === id);
      if (t?.chatUnread && t.chatLast?.at === upTo) tell.push(taskChatService!.markRead(id));
      if (c?.unread && c.last?.at === upTo) tell.push(dmService!.markRead(id));
    }
    telling.current = true;
    void Promise.all(tell)
      .then(() => (tell.length ? Promise.all([reloadTasks(), reloadDms()]) : null))
      .catch(() => undefined) // (then the numbers are there again: nothing is lost)
      .then(() => {
        telling.current = false;
        setRead((prev) => new Map([...prev].filter(([id, upTo]) => read.get(id) !== upTo)));
      });
  }, [online, known, read, tasks, dms, reloadTasks, reloadDms]);

  return useMemo(() => {
    if (!read.size) return { tasks, dms };
    return {
      tasks: tasks && tasks.map((t) => (t.chatUnread && read.get(t.id) === t.chatLast?.at ? { ...t, chatUnread: 0 } : t)),
      dms: dms && dms.map((c) => (c.unread && read.get(c.id) === c.last?.at ? { ...c, unread: 0 } : c)),
    };
  }, [tasks, dms, read]);
}
