import { useCallback, useEffect, useMemo, useState } from 'react';
import { dmService } from '../services/dmChat';
import type { DmChat, DmMessage } from '../types';
import { useUndoDelete } from './useUndoDelete';

/** Something deleted in your personal chats that Undo can still bring back: one message, or a whole chat. */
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
    async ([d]) => {
      try {
        if (d.kind === 'chat') {
          await dmService!.deleteChat(d.id);
          markDeleted(d.id);
        } else {
          await dmService!.deleteMessage(d.message, d.forEveryone);
        }
      } catch (err) {
        show(d);
        throw err;
      }
      await reload();
      if (d.kind === 'chat') show(d); // it left the list; if they write again, it may come back
    },
    (err) => setError(err instanceof Error ? err.message : 'It couldn’t be deleted. Try again.'),
  );

  const start = (d: ChatDelete, text: string) => {
    setError('');
    remove([d], text); // (first: this deletes the one before for real)
    hide(d);
  };
  const deleteMessage = (message: DmMessage, forEveryone: boolean) =>
    start(
      { kind: 'message', id: message.id, message, forEveryone, before: messages.get(message.id) },
      forEveryone ? 'Deleted the message for everyone' : 'Deleted the message for you',
    );
  const deleteChat = (chat: DmChat) =>
    start({ kind: 'chat', id: chat.id, chat }, `Deleted your chat with ${chat.otherName}${chat.otherGone ? '' : ' (they keep theirs)'}`);

  const undo = useCallback(() => {
    if (pending) show(pending.tasks[0]);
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
  return { chats: shownChats, messages, error, pending, deleteMessage, deleteChat, undo, commit };
}
