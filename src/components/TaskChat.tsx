import { useOnline } from '../hooks/usePresence';
import { useTaskChat } from '../hooks/useTaskChat';
import { useUploads } from '../hooks/useTaskFiles';
import { addFiles } from '../services/fileUploads';
import type { ChatMessage, TeamTask, User } from '../types';
import ChatView, { firstName } from './ChatView';
import TaskFiles from './TaskFiles';

interface Props {
  task: TeamTask;
  user: User;
  /** Back (the ← in the header, or Esc). */
  onClose: () => void;
  /** What the ← says: back to the tasks, or to the list of chats. */
  backLabel?: string;
  /** After the chat is marked read (the page loads the task lists again, so the numbers go). */
  onRead?: () => void;
  /** Opens the task's window (pressing the task's name under the person's). */
  onOpenTask?: () => void;
}

/**
 * A team task's chat: the owner and the member doing it. Opens from the chat button on the task's card, on the
 * chat page (ChatPage.tsx: the list of chats on its left on computers, the whole screen on phones).
 * New messages show up live. The Files button in the header shows every file on the task.
 */
export default function TaskChat({ task, user, onClose, backLabel = 'Back to the tasks', onRead, onOpenTask }: Props) {
  const chat = useTaskChat(task, user, onRead);
  const uploads = useUploads(task.id);

  // Who's on the other side.
  const isOwner = task.ownerId === user.id;
  const otherId = isOwner ? task.assigneeId : task.ownerId;
  const otherName = isOwner ? (task.assigneeName ?? (task.assigneeId ? 'Someone' : 'Nobody')) : task.ownerName;
  // The green dot (only for someone still in the team: Supabase won't tell you about anyone else).
  const watchId = isOwner && !task.assigneeInTeam ? null : otherId;
  const online = useOnline(watchId ? [watchId] : []).has(watchId ?? '');
  // The owner can't write when nobody can read it: the person left the team, or their account is gone.
  const closedNote = !isOwner
    ? ''
    : !task.assigneeId
      ? 'Nobody is doing this task now (their account was deleted). Give it to someone to chat with them.'
      : !task.assigneeInTeam
        ? `${otherName} left the team, so they can’t read this chat. Give the task to someone else to chat with them.`
        : '';
  // Files from the chat too (📎, or dropped on it): the owner always, the member until the task is Done.
  const canAttach = !closedNote && (isOwner || task.status !== 'done');

  // Older conversations (with whoever did the task before) get a heading, so it's clear who said what to whom.
  const doer = task.assigneeId;
  const doerFirst = firstName(task.assigneeName ?? 'They');
  const ownerFirst = firstName(task.ownerName);
  function threadLabel(m: ChatMessage): string {
    if (!isOwner) return m.memberId === user.id ? 'Your chat' : `Earlier chat with ${m.memberName}`;
    if (m.memberId === doer) return `Chat with ${m.memberName}`;
    const seen = !doer ? '' : m.memberSees ? ` · ${doerFirst} can see this` : ` · ${doerFirst} can’t see this`;
    return `Chat with ${m.memberName}${seen}`;
  }

  return (
    <ChatView
      chat={chat}
      user={user}
      draftKey={task.id}
      uploads={uploads}
      otherName={otherName}
      online={online}
      sub={
        onOpenTask ? (
          <button type="button" className="chat-head-task" onClick={onOpenTask} title={`Open the task: ${task.title}`}>
            {task.title}
          </button>
        ) : (
          <span title={task.title}>{task.title}</span>
        )
      }
      files={{
        count: task.fileCount,
        label: 'Files in this task',
        title: 'Every file in this task',
        panel: (close) => <TaskFiles task={task} user={user} onClose={close} />,
      }}
      closedNote={closedNote}
      canAttach={canAttach}
      onAttach={(files) => addFiles(task.id, files)}
      onClose={onClose}
      backLabel={backLabel}
      emptyText={
        closedNote
          ? 'Nobody can read this chat right now.'
          : isOwner
            ? `Anything to add about this task? Write to ${firstName(otherName)} here.`
            : `Questions about this task? Ask ${ownerFirst} here.`
      }
      threads={{
        show: chat.messages.some((m) => m.memberId !== doer),
        of: (m) => m.memberId,
        label: threadLabel,
        hidden: (m) => isOwner && !m.memberSees,
      }}
    />
  );
}
