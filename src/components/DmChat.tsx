import { useState } from 'react';
import { useOnline } from '../hooks/usePresence';
import { useDmChat } from '../hooks/useTaskChat';
import { useUploads } from '../hooks/useTaskFiles';
import { addFiles, dmTarget } from '../services/fileUploads';
import type { DmChat as DmChatInfo, User } from '../types';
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
  /** Deletes the whole chat, only for you (then the page closes it). */
  onDelete?: () => Promise<void>;
}

/**
 * A personal chat: you and someone in a team with you. Only the two of you can read it (a team's owner can't read
 * its members' chats). Messages and files show up live, like a task's chat. When you're no longer in a team
 * together it stays, read-only.
 */
export default function DmChat({ chat, user, onClose, backLabel, onRead, onDelete }: Props) {
  const state = useDmChat(chat, user, onRead);
  const [deleteError, setDeleteError] = useState('');
  const target = dmTarget(chat.id);
  const uploads = useUploads(target);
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

  // The 🗑 in the header: the whole chat, only for you. The other person keeps theirs.
  async function deleteChat() {
    if (!onDelete) return;
    const after = chat.otherGone
      ? 'It can’t be brought back.'
      : `${first} keeps theirs. If they write again, it comes back with only the new messages.`;
    const question = `Delete your chat with ${chat.otherName}?\n\nIt goes from your list, with its messages and files. ${after}`;
    if (!window.confirm(question)) return;
    setDeleteError('');
    try {
      await onDelete();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'The chat couldn’t be deleted. Try again.');
    }
  }

  return (
    <ChatView
      chat={state}
      user={user}
      draftKey={target}
      unread={chat.unread}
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
      onAttach={(files) => addFiles(target, files)}
      onClose={onClose}
      backLabel={backLabel}
      emptyText={closedNote ? 'Nobody can write here now.' : `Say hello to ${first}. Only the two of you can read this chat.`}
      onDeleteChat={onDelete ? () => void deleteChat() : undefined}
      notice={deleteError}
    />
  );
}
