import { useCallback, useEffect, useRef, useState } from 'react';
import { dmDeletedFromEvent, dmMessageFromEvent, dmService } from '../services/dmChat';
import { dmTarget, onUploadDone } from '../services/fileUploads';
import { taskChatService, watchChat } from '../services/taskChat';
import { watchDms, watchTaskFiles } from '../services/teamTasks';
import type { ChatLine, ChatMessage, DmChat, DmMessage, TeamTask, User } from '../types';

/** A message you wrote that isn't saved yet: on its way, or it failed (then it can be sent again). */
export interface PendingMessage {
  key: string;
  body: string;
  failed: string | null;
}

/** Reading a burst of messages counts once: wait this long after the last one before saying "read". */
const READ_DELAY_MS = 600;

/** Puts messages in time order (and drops repeats: a message can come back from the server and live). */
function merge<M extends ChatLine>(a: M[], b: M[]): M[] {
  const byId = new Map<string, M>();
  for (const m of [...a, ...b]) byId.set(m.id, m);
  return [...byId.values()].sort((x, y) => x.createdAt.localeCompare(y.createdAt) || x.id.localeCompare(y.id));
}

/** Where a chat's messages come from: a task's chat, or a personal chat. */
interface ChatSource<M extends ChatLine> {
  available: boolean;
  list: (olderThan?: string) => Promise<{ messages: M[]; more: boolean }>;
  send: (body: string) => Promise<{ id: string; body: string; createdAt: string }>;
  markRead: () => Promise<void>;
  /** Your own message as it shows once it's saved. */
  own: (saved: { id: string; body: string; createdAt: string }) => M;
  /** New messages, live; `onResync` when the connection is back after a break. Returns a stop function. */
  watch: (onMessage: (m: M) => void, onResync: () => void) => () => void;
  /** Its files changed (a file's line added, or marked removed), or one of your uploads finished. */
  watchFiles: (changed: () => void) => () => void;
  /** Personal chats: deleting a message (just for you, or one of yours for everyone). */
  remove?: (m: M, forEveryone: boolean) => Promise<void>;
  /** Messages deleted, live: for everyone (by their sender), or just for you (on another of your devices). */
  watchDeleted?: (onDeleted: (id: string, justMe: boolean) => void) => () => void;
}

/** How a message deleted for everyone shows: no text, no file. */
const asDeleted = <M extends ChatLine>(m: M): M => ({ ...m, body: '', file: null, deleted: true });

/**
 * One chat, while it's open: the messages (oldest first), live; sending, with a "sending…" bubble that turns into
 * the real message (or says it failed); older messages on request; and "read": on opening, and whenever a message
 * comes in while you're looking. `chatKey` is the task's or the chat's id.
 */
export function useChat<M extends ChatLine>(chatKey: string, source: ChatSource<M>, userId: string, onRead?: () => void) {
  const [messages, setMessages] = useState<M[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const readTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const nextKey = useRef(0);
  // Messages you deleted just for you while the chat is open: a load that was already on its way leaves them out.
  const hidden = useRef(new Set<string>());
  const shown = useCallback((list: M[]) => (hidden.current.size ? list.filter((m) => !hidden.current.has(m.id)) : list), []);
  // The latest source (it's made afresh on each render), so the effects below only restart for another chat.
  const sourceRef = useRef(source);
  useEffect(() => {
    sourceRef.current = source;
  });

  const onReadRef = useRef(onRead);
  useEffect(() => {
    onReadRef.current = onRead;
  }, [onRead]);

  /** Tells the database you've read the chat up to now; then the lists load again (the number goes). */
  const sendRead = useCallback(() => {
    readTimer.current = undefined;
    if (document.visibilityState !== 'visible' || !sourceRef.current.available) return;
    sourceRef.current.markRead().then(
      () => onReadRef.current?.(),
      () => {}, // not important enough to bother anyone: it's tried again on the next message or opening
    );
  }, []);

  const markRead = useCallback(() => {
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(sendRead, READ_DELAY_MS);
  }, [sendRead]);

  /** Loads the newest messages and adds them to what's there (first open, coming back, a lost connection). */
  const loadNewest = useCallback(
    async (first: boolean) => {
      if (!sourceRef.current.available) return;
      try {
        const page = await sourceRef.current.list();
        setMessages((prev) => shown(merge(prev, page.messages)));
        if (first) setMore(page.more);
        setError('');
        markRead();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Couldn’t load the chat.');
      } finally {
        if (first) setLoading(false);
      }
    },
    [markRead, shown],
  );

  /** A message deleted: gone (just for you), or "This message was deleted" (for everyone). */
  const applyDeleted = useCallback(
    (id: string, justMe: boolean) => {
      if (justMe) {
        hidden.current.add(id);
        setMessages((prev) => shown(prev));
      } else {
        setMessages((prev) => prev.map((m) => (m.id === id ? asDeleted(m) : m)));
      }
    },
    [shown],
  );

  useEffect(() => {
    setMessages([]);
    setPending([]);
    setLoading(true);
    hidden.current = new Set();
    void loadNewest(true);
    const stop = sourceRef.current.watch(
      (m) => {
        setMessages((prev) => merge(prev, [m]));
        if (m.senderId !== userId) markRead();
      },
      () => void loadNewest(false),
    );
    // A file added (its line) or removed (its line says so): load the newest messages again.
    const stopFiles = sourceRef.current.watchFiles(() => void loadNewest(false));
    const stopDeleted = sourceRef.current.watchDeleted?.(applyDeleted);
    const onVisible = () => document.visibilityState === 'visible' && void loadNewest(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      stopFiles();
      stopDeleted?.();
      // Closing the chat just after a message came in: it was seen, so say "read" now instead of dropping it.
      if (readTimer.current !== undefined) {
        clearTimeout(readTimer.current);
        sendRead();
      }
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [chatKey, userId, loadNewest, markRead, sendRead, applyDeleted]);

  /** "Show earlier messages". */
  const loadOlder = useCallback(async () => {
    if (!sourceRef.current.available || loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    try {
      const page = await sourceRef.current.list(messages[0].id);
      setMessages((prev) => shown(merge(page.messages, prev)));
      setMore(page.more);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t load the earlier messages.');
    } finally {
      setLoadingOlder(false);
    }
  }, [messages, loadingOlder, shown]);

  const deliver = useCallback(async (key: string, body: string) => {
    try {
      const saved = await sourceRef.current.send(body);
      const mine = sourceRef.current.own(saved);
      setPending((prev) => prev.filter((p) => p.key !== key));
      setMessages((prev) => merge(prev, [mine]));
    } catch (err) {
      const why = err instanceof Error ? err.message : 'Not sent.';
      setPending((prev) => prev.map((p) => (p.key === key ? { ...p, failed: why } : p)));
    }
  }, []);

  /** Sends a message (shown straight away as "sending…"). */
  const send = useCallback(
    (body: string) => {
      const text = body.trim();
      if (!text || !sourceRef.current.available) return;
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

  /**
   * Deletes a message (personal chats): just for you, or one of yours for everyone. It changes on screen once the
   * database has done it; if it couldn't, the reason shows under the messages.
   */
  const deleteMessage = useCallback(
    async (m: M, forEveryone: boolean) => {
      if (!sourceRef.current.remove) return;
      try {
        await sourceRef.current.remove(m, forEveryone);
        applyDeleted(m.id, !forEveryone);
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'The message couldn’t be deleted. Try again.');
      }
    },
    [applyDeleted],
  );

  return {
    messages,
    pending,
    loading,
    loadingOlder,
    more,
    error,
    loadOlder,
    send,
    retry,
    discard,
    canDelete: Boolean(source.remove),
    deleteMessage,
  };
}

/** What useChat() gives a chat on screen. */
export type ChatState<M extends ChatLine> = ReturnType<typeof useChat<M>>;

/** A team task's chat (between the owner and the member doing it). */
export function useTaskChat(task: TeamTask, user: User, onRead?: () => void) {
  const source: ChatSource<ChatMessage> = {
    available: Boolean(taskChatService),
    list: (olderThan) => taskChatService!.list(task.id, olderThan),
    send: (body) => taskChatService!.send(task.id, body),
    markRead: () => taskChatService!.markRead(task.id),
    // In the conversation with whoever does the task now.
    own: (saved) => ({
      id: saved.id,
      taskId: task.id,
      memberId: task.assigneeId ?? user.id,
      memberName: task.assigneeName ?? user.name,
      senderId: user.id,
      senderName: user.name,
      body: saved.body,
      createdAt: saved.createdAt,
      memberSees: true,
      file: null,
    }),
    watch: (onMessage, onResync) => watchChat(user.id, task.id, onMessage, onResync),
    watchFiles: (changed) => {
      const stopLive = watchTaskFiles(user.id, (id) => id === task.id && changed(), () => {});
      const stopUploads = onUploadDone((target) => target === task.id && changed());
      return () => {
        stopLive();
        stopUploads();
      };
    },
  };
  return useChat(task.id, source, user.id, onRead);
}

/** A personal chat (between you and someone in a team with you). */
export function useDmChat(chat: DmChat, user: User, onRead?: () => void) {
  const source: ChatSource<DmMessage> = {
    available: Boolean(dmService),
    list: (olderThan) => dmService!.list(chat.id, olderThan),
    send: (body) => dmService!.send(chat.id, body),
    markRead: () => dmService!.markRead(chat.id),
    own: (saved) => ({
      id: saved.id,
      chatId: chat.id,
      senderId: user.id,
      senderName: user.name,
      body: saved.body,
      createdAt: saved.createdAt,
      file: null,
    }),
    watch: (onMessage, onResync) =>
      watchDms(user.id, {
        onDm: (payload) => {
          const m = dmMessageFromEvent(payload);
          if (m && m.chatId === chat.id) onMessage(m);
        },
        onResync,
      }),
    watchFiles: (changed) => {
      const stopLive = watchDms(user.id, { onDmFiles: (id) => id === chat.id && changed() });
      const stopUploads = onUploadDone((target) => target === dmTarget(chat.id) && changed());
      return () => {
        stopLive();
        stopUploads();
      };
    },
    remove: (m, forEveryone) => dmService!.deleteMessage(m, forEveryone),
    watchDeleted: (onDeleted) =>
      watchDms(user.id, {
        onDmDeleted: (payload) => {
          const d = dmDeletedFromEvent(payload);
          if (d && d.chatId === chat.id) onDeleted(d.id, d.justMe);
        },
      }),
  };
  return useChat(chat.id, source, user.id, onRead);
}
