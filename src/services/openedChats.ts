// The chats you've opened since the app was opened: the newest messages of each, as they are now. So a chat you know is
// there at once when you open it again, and what's newer is asked for meanwhile (asked by the user 28 Dec 2026). Only in
// this page's memory: nothing of a chat is kept on the device, and it's all gone once you log out (AuthContext).
//
// An open chat puts its messages here itself (hooks/useTaskChat.ts). What happens in one that's closed is heard live,
// here: a new message, one changed or deleted, a reaction, one of yours read. After a break in the connection some may be
// missing. Then no more are added (there would be a gap nobody sees), and the newest come in once the chat is open.
import type { ChatLine } from '../types';
import { chatEventFrom, merge, withChange, withoutThese, withSeen, type Messages, type SeenBy } from '../utils/chat';
import { dmDeletedFromEvent, dmMessageFromEvent } from './dmChat';
import { CHAT_PAGE, deletedFromEvent, messageFromEvent } from './taskChat';
import { watchChatEvents, watchDeletedMessages, watchDms, watchTaskMessages } from './teamTasks';

type Kind = 'task' | 'dm';

interface OpenedChat<M extends ChatLine> extends Messages<M> {
  seenBy: SeenBy<M>;
  /** Some of the newest may be missing. */
  behind: boolean;
}

let owner: string | null = null; // whose chats these are
let stop: (() => void) | null = null; // (listening only starts with the first chat)
const chats = new Map<string, OpenedChat<ChatLine>>();
const keyOf = (kind: Kind, id: string) => `${kind} ${id}`;

/** Who's logged in here (null: nobody). Someone else: the chats of the one before are gone. */
export function openedChatsOf(userId: string | null): void {
  if (userId === owner) return;
  owner = userId;
  chats.clear();
  stop?.();
  stop = null;
}

/** A chat you've opened before (a task's id, or a personal chat's), or null. */
export const openedChat = <M extends ChatLine>(userId: string, kind: Kind, id: string): OpenedChat<M> | null =>
  (userId === owner && (chats.get(keyOf(kind, id)) as unknown as OpenedChat<M>)) || null;

/** An open chat's messages, for the next time: the newest of them, as many as one load brings. An empty one isn't kept. */
export function keepOpened<M extends ChatLine>(userId: string, kind: Kind, id: string, chat: OpenedChat<M>): void {
  if (userId !== owner) return; // (they've logged out meanwhile)
  const key = keyOf(kind, id);
  if (!chat.messages.length) {
    chats.delete(key);
    return;
  }
  const messages = chat.messages.slice(-CHAT_PAGE);
  chats.set(key, { ...chat, messages, more: chat.more || messages.length < chat.messages.length } as unknown as OpenedChat<ChatLine>);
  stop ??= listen(userId);
}

/** You deleted this chat. */
export const forgetOpened = (kind: Kind, id: string): void => void chats.delete(keyOf(kind, id));

function listen(userId: string): () => void {
  const change = (kind: Kind, id: string, to: (chat: OpenedChat<ChatLine>) => ChatLine[]) => {
    const chat = chats.get(keyOf(kind, id));
    if (chat) keepOpened(userId, kind, id, { ...chat, messages: to(chat) });
  };
  const came = (kind: Kind, id: string, m: ChatLine) => change(kind, id, (chat) => (chat.behind ? chat.messages : merge(chat.messages, [m])));
  const afterBreak = () => chats.forEach((chat, key) => chats.set(key, { ...chat, behind: true }));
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
