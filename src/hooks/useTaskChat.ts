import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { dmDeletedFromEvent, dmMessageFromEvent, dmService } from '../services/dmChat';
import { dmTarget, onUploadDone } from '../services/fileUploads';
import { hasInternet, whyNotLoaded } from '../services/internet';
import { keepOpened, openedChat } from '../services/openedChats';
import { deletedFromEvent, taskChatService, watchChat } from '../services/taskChat';
import { watchChatEvents, watchDeletedMessages, watchDms, watchTaskFiles } from '../services/teamTasks';
import {
  dropMessage,
  heardMine,
  onMessageSent,
  onWaitingMessages,
  sendAgain,
  waitingMessages,
  writeMessage,
  type SentMessage,
  type WaitingMessage,
} from '../services/waitingMessages';
import type { ChatLine, ChatMessage, DmChat, DmMessage, Reaction, TeamTask, User } from '../types';
import {
  chatEventFrom,
  merge,
  reactedWith,
  withChange,
  withNewest,
  withoutThese,
  withReaction,
  withSeen,
  type Messages,
  type SeenBy,
} from '../utils/chat';
import { useInternet } from './useInternet';

/** Reading a burst of messages counts once: wait this long after the last one before saying "read". */
const READ_DELAY_MS = 600;
/** "typing…": while you write, the other person is told at most this often… */
const TYPING_PING_MS = 3000;
/** …and their dots go this long after the last time they heard it (so they stop when you pause or leave). */
const TYPING_SHOW_MS = 6000;
/** Another tab sent what you wrote: this one loads the newest messages, this long after the last change. */
const OTHER_TAB_MS = 300;

/** Where a chat's messages come from: a task's chat, or a personal chat. */
interface ChatSource<M extends ChatLine> {
  available: boolean;
  /** When the newest message was sent, as the lists know it. null: nobody has written yet; undefined: they can't tell (an older database). */
  lastAt: string | null | undefined;
  list: (olderThan?: string) => Promise<{ messages: M[]; more: boolean }>;
  markRead: () => Promise<void>;
  /** Your own message as it shows once it's saved. */
  own: (saved: SentMessage) => M;
  /** New messages, live; `onResync` when the connection is back after a break. Returns a stop function. */
  watch: (onMessage: (m: M) => void, onResync: () => void) => () => void;
  /** Its files changed (a file's line added, or marked removed), or one of your uploads finished. */
  watchFiles: (changed: () => void) => () => void;
  /** Messages deleted, live: for everyone (by their sender), or just for you (on another of your devices). */
  watchDeleted: (onDeleted: (id: string, justMe: boolean) => void) => () => void;
  /** Chat extras: which kind of chat this is, in the live events (with `chatKey`: which one). */
  kind: 'task' | 'dm';
  seenBy: SeenBy<M>;
  /** Adds or takes off one of your reactions; resolves to the message's reactions now. */
  react: (m: M, emoji: string, adding: boolean) => Promise<Reaction[]>;
  /** Changes one of your messages; resolves to it as saved. */
  edit: (m: M, body: string) => Promise<{ body: string; editedAt: string | null }>;
  /** Tells the other person you're writing (or stopped); resolves to false when the database can't at all. */
  typing: (typing: boolean) => Promise<boolean>;
}

/** When someone has seen a message in a task's chat: the owner's is for the member of its conversation, the member's for the owner. */
export const taskSeenBy =
  (task: TeamTask, userId: string): SeenBy<ChatMessage> =>
  (m, readerId) =>
    task.ownerId === userId ? m.memberId === readerId : readerId === task.ownerId;
export const dmSeenBy =
  (userId: string): SeenBy<DmMessage> =>
  (_m, readerId) =>
    readerId !== userId;

/**
 * One chat, while it's open: the messages (oldest first), live; sending, with a "sending…" bubble that turns into
 * the real message (or says it failed); older messages on request; and "read": on opening, and whenever a message
 * comes in while you're looking. `chatKey` is the task's or the chat's id. (For another chat it's made afresh: its
 * component has the chat as its `key`.)
 *
 * A chat you know is there at once (services/openedChats.ts), and so is one that nobody has written in yet: the newest are
 * asked for meanwhile, and only what's different changes. `upToDate`: they're here, or nothing is missing as far as the
 * lists know. Any other chat is `loading` until they're here. With no internet, one that this device doesn't know is
 * `missing`: you can write in it all the same. What you write waits on the device until the server has it
 * (services/waitingMessages.ts), also when you close the chat.
 */
export function useChat<M extends ChatLine>(chatKey: string, source: ChatSource<M>, userId: string, onRead?: () => void) {
  const offline = !useInternet();
  const [start] = useState(() => {
    const { kind, lastAt } = source;
    const known = lastAt === null ? null : openedChat<M>(userId, kind, chatKey);
    return {
      list: { messages: known?.messages ?? [], more: known?.more ?? false },
      loading: !known && lastAt !== null,
      upToDate: lastAt === null || Boolean(known && !known.behind && lastAt && known.messages[known.messages.length - 1].createdAt >= lastAt),
    };
  });
  const [list, setList] = useState<Messages<M>>(start.list);
  const { messages, more } = list;
  const setMessages = useCallback(
    (change: (prev: M[]) => M[]) =>
      setList((prev) => {
        const next = change(prev.messages);
        return next === prev.messages ? prev : { ...prev, messages: next };
      }),
    [],
  );
  const [loaded, setLoaded] = useState(!start.loading);
  const [upToDate, setUpToDate] = useState(start.upToDate);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const readTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Messages you deleted just for you while the chat is open: a load that was already on its way leaves them out.
  const hidden = useRef(new Set<string>());
  const shown = useCallback((list: M[]) => (hidden.current.size ? list.filter((m) => !hidden.current.has(m.id)) : list), []);
  // The latest source (it's made afresh on each render), so the effects below don't restart with it; and what's shown now.
  const sourceRef = useRef(source);
  const now = useRef({ messages, upToDate, pending: [] as WaitingMessage[] });
  useEffect(() => {
    sourceRef.current = source;
    now.current = { messages, upToDate, pending };
  });
  const loads = useRef({ asked: 0, answered: 0 }); // (an answer that comes after a later one's is old)
  const closed = useRef(false);
  // For the next time you open it.
  useEffect(() => {
    const { kind, seenBy } = sourceRef.current;
    if (upToDate) keepOpened(userId, kind, chatKey, { ...list, seenBy, behind: false });
  }, [list, upToDate, userId, chatKey]);
  // Chat extras: the other person writing (their dots); how far each reader has seen (so a message of yours that
  // shows up after the news that it was seen still gets its ✓✓); and when you last told them you're writing.
  const [typing, setTyping] = useState(false);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seenUpTo = useRef(new Map<string, string>());
  const lastPing = useRef(0); // 0: you're not writing (as far as they know)
  const pingsOff = useRef(false); // the database can't pass it on (schema.sql not run again): stop trying

  /** Their dots: on (for a few seconds, unless they're still writing then) or off. */
  const showTyping = useCallback((on: boolean) => {
    clearTimeout(typingTimer.current);
    setTyping(on);
    if (on) typingTimer.current = setTimeout(() => setTyping(false), TYPING_SHOW_MS);
  }, []);

  /** Your messages marked seen as far as each reader has seen them (from the live news). */
  const marked = useCallback((all: M[]) => withSeen(all, userId, seenUpTo.current, sourceRef.current.seenBy), [userId]);

  // What you wrote here that the server doesn't have yet.
  const { kind } = source;
  const waitingHere = useCallback(() => waitingMessages(userId).filter((m) => m.kind === kind && m.chat === chatKey), [userId, kind, chatKey]);
  const [pending, setPending] = useState(waitingHere);

  const onReadRef = useRef(onRead);
  useEffect(() => {
    onReadRef.current = onRead;
  }, [onRead]);

  /** Tells the database you've read the chat up to now; then the lists load again (the number goes). */
  const sendRead = useCallback(() => {
    readTimer.current = undefined;
    if (document.visibilityState !== 'visible' || !sourceRef.current.available || !hasInternet()) return;
    sourceRef.current.markRead().then(
      () => onReadRef.current?.(),
      () => {}, // not important enough to bother anyone: it's tried again on the next message or opening
    );
  }, []);

  const markRead = useCallback(() => {
    clearTimeout(readTimer.current);
    readTimer.current = setTimeout(sendRead, READ_DELAY_MS);
  }, [sendRead]);

  /** Loads the newest messages, which take the place of what's there (first open, coming back, a lost connection). */
  const loadNewest = useCallback(
    async () => {
      const { available, list: load, kind, seenBy } = sourceRef.current;
      if (!available) return;
      const nr = ++loads.current.asked;
      const before = now.current.messages;
      try {
        const { messages: newest, more: older } = await load();
        const page = { messages: shown(newest), more: older };
        if (closed.current) {
          // Closed before they were here: they're for the next time (some may have come in since). You haven't read them.
          const kept = openedChat<M>(userId, kind, chatKey);
          if (!kept || kept.behind) keepOpened(userId, kind, chatKey, { ...withNewest(kept ?? { messages: [], more: false }, page, before), seenBy, behind: true });
          return;
        }
        if (nr < loads.current.answered) return;
        loads.current.answered = nr;
        setList((prev) => withNewest(prev, page, before));
        setLoaded(true);
        setUpToDate(true);
        setError('');
        markRead();
      } catch (err) {
        const why = await whyNotLoaded(err, 'Couldn’t load the chat.');
        if (nr > loads.current.answered) setError(why);
      }
    },
    [markRead, shown, userId, chatKey],
  );

  /** A message deleted: gone (just for you), or "This message was deleted" (for everyone). */
  const applyDeleted = useCallback(
    (id: string, justMe: boolean) => {
      if (justMe) hidden.current.add(id);
      setMessages((prev) => withoutThese(prev, [id], justMe));
    },
    [setMessages],
  );

  // Once the server has one, the message takes its bubble's place in the same moment, so nothing blinks. If another tab sent
  // it, its bubble stays until the message is here too.
  useEffect(() => {
    const isGone = (p: WaitingMessage, here: WaitingMessage[]) => !here.some((m) => m.key === p.key);
    const look = (keep = false) =>
      setPending((prev) => {
        const here = waitingHere();
        const next = keep ? [...prev.filter((p) => isGone(p, here)), ...here] : here;
        return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
      });
    look();
    let later: ReturnType<typeof setTimeout> | undefined;
    const stopLooking = onWaitingMessages(userId, (otherTab) => {
      look(otherTab);
      const here = waitingHere();
      if (!otherTab || !now.current.pending.some((p) => isGone(p, here))) return;
      clearTimeout(later);
      later = setTimeout(() => void (hasInternet() ? loadNewest() : Promise.resolve()).then(() => look()), OTHER_TAB_MS);
    });
    const stopHearing = onMessageSent((m, saved) => {
      if (m.kind !== kind || m.chat !== chatKey) return;
      setMessages((prev) => marked(merge(prev, [sourceRef.current.own(saved)])));
      setPending((prev) => prev.filter((p) => p.key !== m.key));
    });
    return () => {
      clearTimeout(later);
      stopLooking();
      stopHearing();
    };
  }, [waitingHere, userId, kind, chatKey, marked, setMessages, loadNewest]);

  /** One of yours came in live: its bubble goes in the same moment (or it would show twice for a moment, and jump). */
  const heard = useCallback(
    (m: M) => {
      heardMine(userId, kind, chatKey, m);
      setPending((prev) => {
        const here = waitingHere();
        const sentElsewhere = prev.findIndex((p) => p.body === m.body.trim() && !here.some((w) => w.key === p.key));
        return sentElsewhere < 0 ? prev : prev.filter((_, i) => i !== sentElsewhere);
      });
    },
    [waitingHere, userId, kind, chatKey],
  );

  useEffect(() => {
    closed.current = false;
    if (start.upToDate) markRead(); // (they're all on the screen already)
    void loadNewest();
    const stop = sourceRef.current.watch(
      (m) => {
        if (m.senderId === userId && !m.file) heard(m);
        setMessages((prev) => marked(merge(prev, [m])));
        if (m.senderId !== userId) {
          markRead();
          showTyping(false); // they sent it: no more dots
        }
      },
      () => {
        setUpToDate(false); // (some may have come in during the break)
        void loadNewest();
      },
    );
    // A file added (its line) or removed (its line says so): load the newest messages again.
    const stopFiles = sourceRef.current.watchFiles(() => void loadNewest());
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
        setMessages(marked);
      } else {
        setMessages((prev) => withChange(prev, e));
      }
    });
    const onVisible = () => document.visibilityState === 'visible' && void loadNewest();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      closed.current = true;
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
  }, [chatKey, userId, start, loadNewest, markRead, sendRead, applyDeleted, marked, setMessages, showTyping, heard]);

  /** "Show earlier messages". */
  const loadOlder = useCallback(async () => {
    if (!sourceRef.current.available || loadingOlder || !messages.length) return;
    setLoadingOlder(true);
    const from = messages[0].id;
    try {
      const page = await sourceRef.current.list(from);
      // (Not if the oldest one has gone meanwhile: see withNewest. Then they'd be for messages that aren't there.)
      setList((prev) => (prev.messages[0]?.id === from ? { messages: shown(merge(page.messages, prev.messages)), more: page.more } : prev));
    } catch (err) {
      setError(await whyNotLoaded(err, 'Couldn’t load the earlier messages.'));
    } finally {
      setLoadingOlder(false);
    }
  }, [messages, loadingOlder, shown]);

  /** Sends a message (shown straight away as "sending…"). */
  const send = useCallback(
    (body: string) => {
      const text = body.trim();
      if (!text || !sourceRef.current.available) return;
      lastPing.current = 0; // the message itself ends their dots
      const { messages: here, upToDate: all } = now.current;
      writeMessage(userId, sourceRef.current.kind, chatKey, text, all ? (here.at(-1)?.createdAt ?? '') : undefined);
    },
    [userId, chatKey],
  );

  /** A failed message: try again. */
  const retry = useCallback((key: string) => sendAgain(userId, key), [userId]);

  /** A failed message, or one that still waits: forget it. */
  const discard = useCallback((key: string) => dropMessage(userId, key), [userId]);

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
    [userId, setMessages],
  );

  /** Changes one of your messages (up to 15 minutes after sending it). Throws with the reason if it can't. */
  const edit = useCallback(async (m: M, body: string) => {
    const saved = await sourceRef.current.edit(m, body);
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, body: saved.body, editedAt: saved.editedAt ?? x.editedAt } : x)));
  }, [setMessages]);

  /** What you're writing changed: tells the other person you're typing (every few seconds at most), or that you stopped. */
  const noteTyping = useCallback((text: string) => {
    if (pingsOff.current || !sourceRef.current.available || !hasInternet()) return;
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
  }, [setMessages]);
  const files = useMemo(() => messages.flatMap((m) => m.file ?? []), [messages]);
  const nothingYet = !loaded && !messages.length;

  return {
    messages,
    /** The files sent in these messages. */
    files,
    pending,
    loading: nothingYet && !offline && !error,
    /** No internet, and its messages aren't on this device. */
    missing: nothingYet && offline,
    // (Without internet: as far as the lists know.)
    upToDate: upToDate || (offline && Boolean(source.lastAt) && messages.at(-1)?.createdAt === source.lastAt),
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
    lastAt: task.chatLast && task.chatLast.at,
    list: (olderThan) => taskChatService!.list(task.id, olderThan),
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
    seenBy: taskSeenBy(task, user.id),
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
    lastAt: chat.last && chat.last.at,
    list: (olderThan) => dmService!.list(chat.id, olderThan),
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
    seenBy: dmSeenBy(user.id),
    react: (m, emoji, adding) => dmService!.react(m.id, emoji, adding),
    edit: (m, body) => dmService!.edit(m.id, body),
    typing: (on) => dmService!.typing(chat.id, on),
  };
  return useChat(chat.id, source, user.id, onRead);
}
