// The chats you know: the newest messages of each, as they are now. So one is there at once when you open it, and what's
// newer is asked for meanwhile (asked by the user 28 Dec 2026). They're also kept on this device (savedChats.ts), so they're
// there without internet, and it's all gone once you log out (AuthContext).
//
// An open chat puts its messages here itself (hooks/useTaskChat.ts), and the ones with the newest messages are loaded
// quietly before you open them (hooks/useKeptChats.ts). What happens in one that's closed is heard live, here: a new
// message, one changed or deleted, a reaction, one of yours read. After a break in the connection some may be missing. Then
// no more are added (there would be a gap nobody sees), until its newest messages are loaded once more.
import type { ChatLast, ChatLine } from '../types';
import { chatEventFrom, merge, withChange, withNewest, withoutThese, withSeen, type Messages, type SeenBy } from '../utils/chat';
import { dmDeletedFromEvent, dmMessageFromEvent } from './dmChat';
import { dropSavedChat, savedChat, savedChatsOf, saveChat } from './savedChats';
import { CHAT_PAGE, deletedFromEvent, messageFromEvent } from './taskChat';
import { watchChatEvents, watchDeletedMessages, watchDms, watchTaskMessages } from './teamTasks';
import { heardMine, type ChatKind as Kind } from './waitingMessages';

interface OpenedChat<M extends ChatLine> extends Messages<M> {
  seenBy: SeenBy<M>;
  /** Some of the newest may be missing. */
  behind: boolean;
  /** One that's behind: when it was last as the server has it (ms). */
  at?: number;
}

/** A kept chat with nothing new in it is loaded again after this long: an older message may have been changed or deleted. */
const OLD_MS = 24 * 60 * 60 * 1000;
/** The lists have this much of the newest message's text (schema.sql: last_body). */
const LAST_LENGTH = 120;

let owner: string | null = null; // whose chats these are
let stop: (() => void) | null = null; // (listening only starts with the first chat)
const chats = new Map<string, OpenedChat<ChatLine>>();
/** The ones that are being loaded quietly: the messages that came in live meanwhile. */
const loading = new Map<string, ChatLine[]>();
const keyOf = (kind: Kind, id: string) => `${kind} ${id}`;

/** Who's logged in here (null: nobody). Someone else: the chats of the one before are gone. */
export function openedChatsOf(userId: string | null): void {
  if (userId === owner) return;
  owner = userId;
  chats.clear();
  loading.clear();
  stop?.();
  stop = null;
}

/** A chat you know (a task's id, or a personal chat's), or null. The one kept on this device may be of a while ago. */
export function openedChat<M extends ChatLine>(userId: string, kind: Kind, id: string): OpenedChat<M> | null {
  const key = keyOf(kind, id);
  const chat = userId === owner && (chats.get(key) as unknown as OpenedChat<M>);
  if (chat) return chat;
  const saved = savedChat<M>(userId, key);
  return saved && { ...saved, seenBy: () => false, behind: true };
}

/** A chat's messages, for the next time: the newest of them, as many as one load brings. An empty one isn't kept. */
export function keepOpened<M extends ChatLine>(userId: string, kind: Kind, id: string, chat: OpenedChat<M>): void {
  if (userId !== owner) return; // (they've logged out meanwhile)
  const key = keyOf(kind, id);
  if (!chat.messages.length) return forgetOpened(kind, id);
  const messages = chat.messages.slice(-CHAT_PAGE);
  const at = (chat.behind && chat.at) || Date.now();
  const kept = { ...chat, at, messages, more: chat.more || messages.length < chat.messages.length };
  chats.set(key, kept as unknown as OpenedChat<ChatLine>);
  saveChat(userId, key, kept);
  stop ??= listen(userId);
}

/** You deleted this chat, or there's nothing in it. */
export function forgetOpened(kind: Kind, id: string): void {
  const key = keyOf(kind, id);
  chats.delete(key);
  if (owner) dropSavedChat(owner, key);
}

/** Only these are still there: what's kept of any other goes. */
export function forgetOthers(userId: string, kind: Kind, ids: string[]): void {
  const there = new Set(ids.map((id) => keyOf(kind, id)));
  const goes = (key: string) => key.startsWith(`${kind} `) && !there.has(key);
  for (const key of [...chats.keys()]) if (goes(key)) chats.delete(key);
  for (const key of savedChatsOf(userId)) if (goes(key)) dropSavedChat(userId, key);
}

/** Is the newest of these the one the lists know (`last`), and not changed or deleted since? */
function hasNewest(messages: ChatLine[], last: ChatLast): boolean {
  const newest = messages.filter((m) => !m.file || m.file.id || m.deleted).at(-1); // (the lists don't count a removed file)
  if (newest?.createdAt !== last.at || Boolean(newest.deleted) !== (last.kind === 'deleted')) return false;
  return newest.body === last.body || (last.body.length >= LAST_LENGTH && newest.body.startsWith(last.body));
}

/**
 * Loads a chat's newest messages quietly, for when you open it (hooks/useKeptChats.ts). `last`: the newest one, as the lists
 * know it. A chat that has it already is only taken from the device, and hears from now on what changes.
 */
export async function keepReady<M extends ChatLine>(userId: string, kind: Kind, id: string, last: ChatLast, load: () => Promise<Messages<M>>, seenBy: SeenBy<M>): Promise<void> {
  if (userId !== owner) return;
  const key = keyOf(kind, id);
  const known = openedChat<M>(userId, kind, id);
  if (known && hasNewest(known.messages, last) && (!known.behind || Date.now() - (known.at ?? 0) < OLD_MS)) {
    if (!chats.has(key)) chats.set(key, { ...known, seenBy } as unknown as OpenedChat<ChatLine>);
    stop ??= listen(userId);
    return;
  }
  stop ??= listen(userId);
  const came: ChatLine[] = [];
  loading.set(key, came);
  try {
    const before = known?.messages ?? [];
    const page = await load();
    const now = openedChat<M>(userId, kind, id);
    if (userId !== owner || (now && !now.behind)) return; // (logged out, or opened meanwhile: then it's all there)
    const { messages, more } = withNewest(now ?? { messages: [], more: false }, page, before);
    keepOpened(userId, kind, id, { messages: merge(messages, came as M[]), more, seenBy, behind: false });
  } finally {
    if (loading.get(key) === came) loading.delete(key);
  }
}

function listen(userId: string): () => void {
  const change = (kind: Kind, id: string, to: (chat: OpenedChat<ChatLine>) => ChatLine[]) => {
    const chat = chats.get(keyOf(kind, id));
    if (chat) keepOpened(userId, kind, id, { ...chat, messages: to(chat) });
  };
  const came = (kind: Kind, id: string, m: ChatLine) => {
    if (m.senderId === userId && !m.file) heardMine(userId, kind, id, m);
    loading.get(keyOf(kind, id))?.push(m);
    change(kind, id, (chat) => (chat.behind ? chat.messages : merge(chat.messages, [m])));
  };
  const afterBreak = () => chats.forEach((chat, key) => chat.behind || chats.set(key, { ...chat, behind: true, at: Date.now() }));
  const stops = [
    watchTaskMessages(
      userId,
      (payload) => {
        const m = messageFromEvent(payload);
        if (m) came('task', m.taskId, m);
      },
      afterBreak,
    ),
    watchDeletedMessages(userId, (payload) => {
      const d = deletedFromEvent(payload);
      if (d) change('task', d.taskId, (chat) => withoutThese(chat.messages, d.ids, d.justMe));
    }),
    watchDms(userId, {
      onDm: (payload) => {
        const m = dmMessageFromEvent(payload);
        if (m) came('dm', m.chatId, m);
      },
      onDmDeleted: (payload) => {
        const d = dmDeletedFromEvent(payload);
        if (d) change('dm', d.chatId, (chat) => withoutThese(chat.messages, [d.id], d.justMe));
      },
    }),
    watchChatEvents(userId, (event, payload) => {
      const e = chatEventFrom(event, payload);
      if (e?.type === 'seen') change(e.kind, e.chatId, (chat) => withSeen(chat.messages, userId, new Map([[e.reader, e.upTo]]), chat.seenBy));
      else if (e) change(e.kind, e.chatId, (chat) => withChange(chat.messages, e));
    }),
  ];
  return () => stops.forEach((f) => f());
}
