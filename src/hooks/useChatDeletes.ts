import { useCallback, useEffect, useMemo, useState } from 'react';
import { dmService } from '../services/dmChat';
import type { DmChat, DmMessage } from '../types';
import { useUndoDelete } from './useUndoDelete';

/** At most this many go to the server at once (browsers let a page that's closing send no more than ten). */
const AT_ONCE = 8;

/** Something deleted in your personal chats that Undo can still bring back: a message (or several at once), or a whole chat. */
type ChatDelete =
  | { kind: 'chat'; id: string; chat: DmChat }
  | { kind: 'message'; id: string; message: DmMessage; forEveryone: boolean; before: boolean | undefined };

/**
 * Deletes in personal chats, with Undo instead of the browser's "Are you sure?" box (Chats page review #1), like
 * tasks. They show as deleted at once, but the database only hears it when the note's time is up (useUndoDelete), so
 * until then nothing has happened for the other person. If it says no, they come back and `error` says why.
 */
export function useChatDeletes(chats: DmChat[] | null, reload: () => Promise<void>, markDeleted: (chatId: string) => void) {
  // How messages show: false = gone (deleted for you), true = "This message was deleted" (for everyone).
  // They stay in here afterwards too: the open chat still has them as they were.
  const [messages, setMessages] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [hiddenChats, setHiddenChats] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState('');

  const hide = useCallback((d: ChatDelete) => {
    if (d.kind === 'chat') setHiddenChats((prev) => new Set(prev).add(d.id));
    else setMessages((prev) => new Map(prev).set(d.id, d.forEveryone));
  }, []);
  /** Back as it was. */
  const show = useCallback((d: ChatDelete) => {
    if (d.kind === 'chat') {
      setHiddenChats((prev) => new Set([...prev].filter((id) => id !== d.id)));
      return;
    }
    setMessages((prev) => {
      const next = new Map(prev);
      if (d.before === undefined) next.delete(d.id);
      else next.set(d.id, d.before);
      return next;
    });
  }, []);

  const { pending, remove, undo: forget, commit } = useUndoDelete<ChatDelete>(
    async (list) => {
      const left = [...list];
      const errors: unknown[] = [];
      const work = async () => {
        for (let d = left.shift(); d; d = left.shift()) {
          try {
            if (d.kind === 'chat') {
              await dmService!.deleteChat(d.id);
              markDeleted(d.id);
            } else {
              await dmService!.deleteMessage(d.message, d.forEveryone);
            }
          } catch (err) {
            show(d); // (only this one is back)
            errors.push(err);
          }
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, work));
      if (errors.length < list.length) await reload();
      if (errors.length) throw errors[0];
      for (const d of list) if (d.kind === 'chat') show(d); // it left the list; if they write again, it may come back
    },
    (err) => setError(err instanceof Error ? err.message : 'It couldn’t be deleted. Try again.'),
  );

  const start = (list: ChatDelete[], text: string) => {
    setError('');
    remove(list, text); // (first: this deletes the one before for real)
    list.forEach(hide);
  };
  const deleteMessages = (list: DmMessage[], forEveryone: boolean) =>
    start(
      list.map((message) => ({ kind: 'message', id: message.id, message, forEveryone, before: messages.get(message.id) })),
      `Deleted ${list.length > 1 ? `${list.length} messages` : 'the message'} for ${forEveryone ? 'everyone' : 'you'}`,
    );
  const deleteChat = (chat: DmChat) =>
    start([{ kind: 'chat', id: chat.id, chat }], `Deleted your chat with ${chat.otherName}${chat.otherGone ? '' : ' (they keep theirs)'}`);

  const undo = useCallback(() => {
    pending?.tasks.forEach(show);
    forget();
  }, [pending, show, forget]);

  // They wrote in a chat that's waiting to be deleted: it comes back, or their message would go unread with it.
  const waiting = pending?.tasks[0].kind === 'chat' ? pending.tasks[0].chat : null;
  const last = waiting && chats?.find((c) => c.id === waiting.id)?.last;
  const wrote = Boolean(waiting && last && last.senderId === waiting.otherId && last.at > (waiting.last?.at ?? ''));
  useEffect(() => {
    if (wrote) undo();
  }, [wrote, undo]);

  const shownChats = useMemo(() => (chats && hiddenChats.size ? chats.filter((c) => !hiddenChats.has(c.id)) : chats), [chats, hiddenChats]);
  return { chats: shownChats, messages, error, pending, deleteMessages, deleteChat, undo, commit };
}
