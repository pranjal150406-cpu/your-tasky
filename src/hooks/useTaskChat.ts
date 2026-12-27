import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dmDeletedFromEvent, dmMessageFromEvent, dmService } from '../services/dmChat';
import { dmTarget, onUploadDone } from '../services/fileUploads';
import { deletedFromEvent, taskChatService, watchChat } from '../services/taskChat';
import { watchChatEvents, watchDeletedMessages, watchDms, watchTaskFiles } from '../services/teamTasks';
import type { ChatLine, ChatMessage, DmChat, DmMessage, Reaction, TeamTask, User } from '../types';
import { chatEventFrom, reactedWith, withReaction } from '../utils/chat';

/** A message you wrote that isn't saved yet: on its way, or it failed (then it can be sent again). */
export interface PendingMessage {
  key: string;
  body: string;
  failed: string | null;
}

/** Reading a burst of messages counts once: wait this long after the last one before saying "read". */
const READ_DELAY_MS = 600;
/** "typing…": while you write, the other person is told at most this often… */
const TYPING_PING_MS = 3000;
/** …and their dots go this long after the last time they heard it (so they stop when you pause or leave). */
const TYPING_SHOW_MS = 6000;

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
  /** Messages deleted, live: for everyone (by their sender), or just for you (on another of your devices). */
  watchDeleted: (onDeleted: (id: string, justMe: boolean) => void) => () => void;
  /** Chat extras: which kind of chat this is, in the live events (with `chatKey`: which one). */
  kind: 'task' | 'dm';
  /** True when `readerId` reading the chat means they've seen your message `m` (in a task's chat: the other one in its conversation). */
  seenBy: (m: M, readerId: string) => boolean;
  /** Adds or takes off one of your reactions; resolves to the message's reactions now. */
  react: (m: M, emoji: string, adding: boolean) => Promise<Reaction[]>;
  /** Changes one of your messages; resolves to it as saved. */
  edit: (m: M, body: string) => Promise<{ body: string; editedAt: string | null }>;
  /** Tells the other person you're writing (or stopped); resolves to false when the database can't at all. */
  typing: (typing: boolean) => Promise<boolean>;
}

/** How a message deleted for everyone shows: no text, no file, no reactions. */
export const asDeleted = <M extends ChatLine>(m: M): M => ({ ...m, body: '', file: null, deleted: true, reactions: [], editedAt: null });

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
  // Chat extras: the other person writing (their dots); how far each reader has seen (so a message of yours that
  // shows up after the news that it was seen still gets its ✓✓); and when you last told them you're writing.
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seenUpTo = useRef(new Map<string, string>());
  const lastPing = useRef(0); // 0: you're not writing (as far as they know)
  const pingsOff = useRef(false); // the database can't pass it on (schema.sql not run again): stop trying
  const answered = useRef(new Set<string>()); // your messages the database said are saved

  /** Their dots: on (for a few seconds, unless they're still writing then) or off. */
  const showTyping = useCallback((on: boolean) => {
    clearTimeout(typingTimer.current);
    setTyping(on);
    if (on) typingTimer.current = setTimeout(() => setTyping(false), TYPING_SHOW_MS);
  }, []);

  /** Your messages marked seen as far as each reader has seen them (from the live news). */
  const withSeen = useCallback(
    (list: M[]) => {
      if (!seenUpTo.current.size) return list;
      let changed = false;
      const next = list.map((m) => {
        if (m.senderId !== userId || m.seen || m.deleted) return m;
        for (const [reader, upTo] of seenUpTo.current) {
          if (m.createdAt <= upTo && sourceRef.current.seenBy(m, reader)) {
            changed = true;
            return { ...m, seen: true };
          }
        }
        return m;
      });
      return changed ? next : list;
    },
    [userId],
  );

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
    setTyping(false);
    hidden.current = new Set();
    seenUpTo.current = new Map();
    lastPing.current = 0;
    void loadNewest(true);
    const stop = sourceRef.current.watch(
      (m) => {
        // Yours, heard live before the answer to sending it: its "sending" bubble goes now (or it would show twice for
        // a moment, and jump).
        if (m.senderId === userId && !answered.current.has(m.id)) {
          setPending((prev) => {
            const sent = prev.find((p) => !p.failed && p.body === m.body);
            return sent ? prev.filter((p) => p !== sent) : prev;
          });
        }
        setMessages((prev) => withSeen(merge(prev, [m])));
        if (m.senderId !== userId) {
          markRead();
          showTyping(false); // they sent it: no more dots
        }
      },
      () => void loadNewest(false),
    );
    // A file added (its line) or removed (its line says so): load the newest messages again.
    const stopFiles = sourceRef.current.watchFiles(() => void loadNewest(false));
    const stopDeleted = sourceRef.current.watchDeleted(applyDeleted);
    // Chat extras, live: read, typing, reactions, a message changed.
    const stopExtras = watchChatEvents(userId, (event, payload) => {
      const e = chatEventFrom(event, payload);
      if (!e || e.kind !== sourceRef.current.kind || e.chatId !== chatKey) return;
      if (e.type === 'typing') {
        if (e.userId !== userId) showTyping(e.typing);
      } else if (e.type === 'seen') {
        if (e.reader === userId) return;
        const before = seenUpTo.current.get(e.reader);
        if (!before || before < e.upTo) seenUpTo.current.set(e.reader, e.upTo);
        setMessages((prev) => withSeen(prev));
      } else if (e.type === 'reaction') {
        setMessages((prev) => prev.map((m) => (m.id === e.id && !m.deleted ? { ...m, reactions: e.reactions } : m)));
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.id === e.id && !m.deleted ? { ...m, body: e.body, editedAt: e.editedAt ?? m.editedAt } : m)),
        );
      }
    });
    const onVisible = () => document.visibilityState === 'visible' && void loadNewest(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stop();
      stopFiles();
      stopDeleted();
      stopExtras();
      clearTimeout(typingTimer.current);
      // Closing the chat just after a message came in: it was seen, so say "read" now instead of dropping it.
      if (readTimer.current !== undefined) {
        clearTimeout(readTimer.current);
        sendRead();
      }
      // Closing it while writing: their dots go now, not in a few seconds.
      if (lastPing.current && Date.now() - lastPing.current < TYPING_SHOW_MS && !pingsOff.current && sourceRef.current.available) {
        sourceRef.current.typing(false).catch(() => {});
      }
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [chatKey, userId, loadNewest, markRead, sendRead, applyDeleted, withSeen, showTyping]);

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

  const deliver = useCallback(
    async (key: string, body: string) => {
      try {
        const saved = await sourceRef.current.send(body);
        answered.current.add(saved.id);
        const mine = sourceRef.current.own(saved);
        setPending((prev) => prev.filter((p) => p.key !== key));
        setMessages((prev) => withSeen(merge(prev, [mine])));
      } catch (err) {
        const why = err instanceof Error ? err.message : 'Not sent.';
        setPending((prev) => prev.map((p) => (p.key === key ? { ...p, failed: why } : p)));
      }
    },
    [withSeen],
  );

  /** Sends a message (shown straight away as "sending…"). */
  const send = useCallback(
    (body: string) => {
      const text = body.trim();
      if (!text || !sourceRef.current.available) return;
      const key = `p${nextKey.current++}`;
      lastPing.current = 0; // the message itself ends their dots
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
   * Your reaction on a message: added, or taken off if it's there already. It shows straight away, then as the
   * database has it; if it couldn't be saved, it goes back and the reason shows under the messages.
   */
  const react = useCallback(
    async (m: M, emoji: string) => {
      if (!sourceRef.current.available) return;
      const adding = !reactedWith(m.reactions, emoji, userId);
      const me = { id: userId, name: 'You' };
      const show = (on: boolean) =>
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reactions: withReaction(x.reactions ?? [], emoji, me, on) } : x)));
      show(adding);
      try {
        const now = await sourceRef.current.react(m, emoji, adding);
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, reactions: now } : x)));
        setError('');
      } catch (err) {
        show(!adding);
        setError(err instanceof Error ? err.message : 'The reaction wasn’t saved. Try again.');
      }
    },
    [userId],
  );

  /** Changes one of your messages (up to 15 minutes after sending it). Throws with the reason if it can't. */
  const edit = useCallback(async (m: M, body: string) => {
    const saved = await sourceRef.current.edit(m, body);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: saved.body, editedAt: saved.editedAt ?? x.editedAt } : x)));
  }, []);

  /** What you're writing changed: tells the other person you're typing (every few seconds at most), or that you stopped. */
  const noteTyping = useCallback((text: string) => {
    if (pingsOff.current || !sourceRef.current.available) return;
    let on: boolean;
    if (text.trim()) {
      if (Date.now() - lastPing.current < TYPING_PING_MS) return;
      lastPing.current = Date.now();
      on = true;
    } else {
      if (!lastPing.current) return;
      lastPing.current = 0;
      on = false;
    }
    sourceRef.current.typing(on).then(
      (ok) => {
        if (!ok) pingsOff.current = true;
      },
      () => {}, // not important enough to bother anyone
    );
  }, []);

  /** Files you deleted: their lines say so at once (the others hear it live). */
  const filesGone = useCallback((ids: string[]) => {
    const gone = new Set(ids);
    setMessages((prev) => prev.map((m) => (m.file?.id && gone.has(m.file.id) ? { ...m, file: { ...m.file, id: null, path: null } } : m)));
  }, []);
  const files = useMemo(() => messages.flatMap((m) => m.file ?? []), [messages]);

  return {
    messages,
    /** The files sent in these messages. */
    files,
    pending,
    loading,
    loadingOlder,
    more,
    error,
    loadOlder,
    send,
    retry,
    discard,
    /** The other person is writing (show their dots). */
    typing,
    react,
    edit,
    filesGone,
    /** You deleted a message: it's gone (just for you), or shows as deleted. */
    applyDeleted,
    noteTyping,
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
    watchDeleted: (onDeleted) =>
      watchDeletedMessages(user.id, (payload) => {
        const d = deletedFromEvent(payload);
        if (d?.taskId === task.id) d.ids.forEach((id) => onDeleted(id, d.justMe));
      }),
    kind: 'task',
    // The owner's message is for the member of its conversation; the member's, for the owner.
    seenBy: (m, readerId) => (task.ownerId === user.id ? m.memberId === readerId : readerId === task.ownerId),
    react: (m, emoji, adding) => taskChatService!.react(m.id, emoji, adding),
    edit: (m, body) => taskChatService!.edit(m.id, body),
    typing: (on) => taskChatService!.typing(task.id, on),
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
    watchDeleted: (onDeleted) =>
      watchDms(user.id, {
        onDmDeleted: (payload) => {
          const d = dmDeletedFromEvent(payload);
          if (d && d.chatId === chat.id) onDeleted(d.id, d.justMe);
        },
      }),
    kind: 'dm',
    seenBy: (_m, readerId) => readerId !== user.id,
    react: (m, emoji, adding) => dmService!.react(m.id, emoji, adding),
    edit: (m, body) => dmService!.edit(m.id, body),
    typing: (on) => dmService!.typing(chat.id, on),
  };
  return useChat(chat.id, source, user.id, onRead);
}
