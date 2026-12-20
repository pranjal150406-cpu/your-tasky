import { useCallback, useEffect, useRef, useState } from 'react';
import { onUploadDone } from '../services/fileUploads';
import { taskChatService, watchChat } from '../services/taskChat';
import { watchTaskFiles } from '../services/teamTasks';
import type { ChatMessage, TeamTask, User } from '../types';

/** A message you wrote that isn't saved yet: on its way, or it failed (then it can be sent again). */
export interface PendingMessage {
  key: string;
  body: string;
  failed: string | null;
}

/** Reading a burst of messages counts once: wait this long after the last one before saying "read". */
const READ_DELAY_MS = 600;

/** Puts messages in time order (and drops repeats: a message can come back from the server and live). */
function merge(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}

/**
 * One task's chat, while its window is open: the messages (oldest first), live; sending, with a
 * "sending…" bubble that turns into the real message (or says it failed); older messages on request;
 * and "read": on opening, and whenever a message comes in while you're looking.
 */
export function useTaskChat(task: TeamTask, user: User, onRead?: () => void) {
  const taskId = task.id;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const readTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nextKey = useRef(0);
  // The latest task, for building your own messages (who does it now) without restarting the effects.
  const taskRef = useRef(task);
  useEffect(() => {
    taskRef.current = task;
  }, [task]);

  const onReadRef = useRef(onRead);
  useEffect(() => {
    onReadRef.current = onRead;
  }, [onRead]);

  /** Tells the database you've read the chat up to now; then the task lists load again (the number goes). */
  const sendRead = useCallback(() => {
    readTimer.current = undefined;
    if (document.visibilityState !== 'visible' || !taskChatService) return;
    taskChatService.markRead(taskId).then(
      () => onReadRef.current?.(),
      () => {}, // not important enough to bother anyone: it's tried again on the next message or opening
    );
  }, [taskId]);

  const markRead = useCallback(() => {
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(sendRead, READ_DELAY_MS);
  }, [sendRead]);

  /** Loads the newest messages and adds them to what's there (first open, coming back, a lost connection). */
  const loadNewest = useCallback(
    async (first: boolean) => {
      if (!taskChatService) return;
      try {
        const page = await taskChatService.list(taskId);
        setMessages((prev) => merge(prev, page.messages));
        if (first) setMore(page.more);
        setError('');
        markRead();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Couldn’t load the chat.');
      } finally {
        if (first) setLoading(false);
      }
    },
    [taskId, markRead],
  );

  useEffect(() => {
    setMessages([]);
    setPending([]);
    setLoading(true);
    void loadNewest(true);
    const stop = watchChat(
      user.id,
      taskId,
      (m) => {
        setMessages((prev) => merge(prev, [m]));
        if (m.senderId !== user.id) markRead();
      },
      () => void loadNewest(false),
    );
    // A file added (its chat line) or removed (its line says so): load the newest messages again.
    const stopFiles = watchTaskFiles(user.id, (id) => id === taskId && void loadNewest(false), () => {});
    const stopUploads = onUploadDone((id) => id === taskId && void loadNewest(false));
    const onVisible = () => document.visibilityState === 'visible' && void loadNewest(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      stopFiles();
      stopUploads();
      // Closing the window just after a message came in: it was seen, so say "read" now instead of dropping it.
      if (readTimer.current !== undefined) {
        clearTimeout(readTimer.current);
        sendRead();
      }
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [taskId, user.id, loadNewest, markRead, sendRead]);

  /** "Show earlier messages". */
  const loadOlder = useCallback(async () => {
    if (!taskChatService || loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    try {
      const page = await taskChatService.list(taskId, messages[0].id);
      setMessages((prev) => merge(page.messages, prev));
      setMore(page.more);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t load the earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [taskId, messages, loadingOlder]);

  const deliver = useCallback(
    async (key: string, body: string) => {
      try {
        const saved = await taskChatService!.send(taskId, body);
        const t = taskRef.current;
        const mine: ChatMessage = {
          id: saved.id,
          taskId,
          memberId: t.assigneeId ?? user.id,
          memberName: t.assigneeName ?? user.name,
          senderId: user.id,
          senderName: user.name,
          body: saved.body,
          createdAt: saved.createdAt,
          memberSees: true,
          file: null,
        };
        setPending((prev) => prev.filter((p) => p.key !== key));
        setMessages((prev) => merge(prev, [mine]));
      } catch (err) {
        const why = err instanceof Error ? err.message : 'Not sent.';
        setPending((prev) => prev.map((p) => (p.key === key ? { ...p, failed: why } : p)));
      }
    },
    [taskId, user.id, user.name],
  );

  /** Sends a message (shown straight away as "sending…"). */
  const send = useCallback(
    (body: string) => {
      const text = body.trim();
      if (!text || !taskChatService) return;
      const key = `p${nextKey.current++}`;
      setPending((prev) => [...prev, { key, body: text, failed: null }]);
      void deliver(key, text);
    },
    [deliver],
  );

  /** A failed message: try again. */
  const retry = useCallback(
    (key: string) => {
      const p = pending.find((x) => x.key === key);
      if (!p) return;
      setPending((prev) => prev.map((x) => (x.key === key ? { ...x, failed: null } : x)));
      void deliver(key, p.body);
    },
    [pending, deliver],
  );

  /** A failed message: forget it. */
  const discard = useCallback((key: string) => setPending((prev) => prev.filter((p) => p.key !== key)), []);

  return { messages, pending, loading, loadingOlder, more, error, loadOlder, send, retry, discard };
}
