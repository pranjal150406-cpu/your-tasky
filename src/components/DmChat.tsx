import { useMemo } from 'react';
import { useOnline } from '../hooks/usePresence';
import { asDeleted, useDmChat } from '../hooks/useTaskChat';
import { useUploads } from '../hooks/useTaskFiles';
import { dmService } from '../services/dmChat';
import { addFiles, dmTarget } from '../services/fileUploads';
import type { DmChat as DmChatInfo, DmMessage, User } from '../types';
import ChatView, { firstName } from './ChatView';
import { DmFiles } from './TaskFiles';

interface Props {
  chat: DmChatInfo;
  user: User;
  /** Back (the ← in the header, or Esc). */
  onClose: () => void;
  backLabel: string;
  /** After the chat is marked read (the page loads the chats again, so the numbers go). */
  onRead?: () => void;
  /** Messages you've deleted: false = gone (only for you), true = "This message was deleted" (for everyone). */
  deleted: ReadonlyMap<string, boolean>;
  onDeleteMessage: (m: DmMessage, forEveryone: boolean) => void;
  /** The 🗑: deletes the whole chat, only for you (the page closes it, with Undo). */
  onDelete: () => void;
  /** Why a delete didn't work. */
  deleteError: string;
}

/**
 * A personal chat: you and someone in a team with you. Only the two of you can read it (a team's owner can't read
 * its members' chats). Messages and files show up live, like a task's chat. When you're no longer in a team
 * together it stays, read-only.
 */
export default function DmChat({ chat, user, onClose, backLabel, onRead, deleted, onDeleteMessage, onDelete, deleteError }: Props) {
  const state = useDmChat(chat, user, onRead);
  const target = dmTarget(chat.id);
  const uploads = useUploads(target, state.files);
  // The green dot (only while you're in a team together: Supabase won't tell you about anyone else).
  const watchId = chat.canWrite ? chat.otherId : null;
  const online = useOnline(watchId ? [watchId] : []).has(watchId ?? '');
  const first = firstName(chat.otherName);
  const closedNote = chat.otherGone
    ? 'Their account was deleted, so nobody would read what you write here.'
    : !chat.canWrite
      ? `You’re not in a team with ${first} any more, so you can’t write to them. What you wrote before stays here.`
      : '';
  const where = chat.teams ?? (chat.otherGone ? 'Account deleted' : 'Not in a team with you now');

  // Messages you've deleted show that way at once (also while Undo can still bring them back).
  const { messages: all } = state;
  const messages = useMemo(
    () => (deleted.size ? all.filter((m) => deleted.get(m.id) !== false).map((m) => (deleted.get(m.id) ? asDeleted(m) : m)) : all),
    [all, deleted],
  );

  /** Selected messages, deleted (the window asked first, so there's no Undo). */
  async function deleteMessages(list: DmMessage[], forEveryone: boolean) {
    for (const m of list) {
      await dmService!.deleteMessage(m, forEveryone);
      state.applyDeleted(m.id, !forEveryone);
    }
    onRead?.(); // (the list of chats shows the newest message)
  }

  return (
    <ChatView
      chat={{ ...state, messages }}
      user={user}
      draftKey={target}
      unread={chat.unread}
      noneYet={chat.last === null}
      uploads={uploads}
      otherName={chat.otherName}
      online={online}
      sub={<span title={chat.teams ? `In your teams: ${chat.teams}` : where}>{where}</span>}
      files={{
        count: chat.fileCount,
        label: 'Files in this chat',
        title: 'Every file in this chat',
        panel: (close) => <DmFiles chat={chat} user={user} onClose={close} />,
      }}
      closedNote={closedNote}
      canAttach={!closedNote}
      onAttach={(files) => addFiles(target, files, 'chat')}
      onClose={onClose}
      backLabel={backLabel}
      emptyText={closedNote ? 'Nobody can write here now.' : `Say hello to ${first}. Only the two of you can read this chat.`}
      onDeleteMessage={onDeleteMessage}
      onDeleteMessages={deleteMessages}
      onDeleteChat={onDelete}
      notice={deleteError}
    />
  );
}
