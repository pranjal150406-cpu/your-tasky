import { CalendarClock, Check, Play, Send, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useInternet } from '../hooks/useInternet';
import { useNow } from '../hooks/useNow';
import { useOnline } from '../hooks/usePresence';
import { useTaskChat } from '../hooks/useTaskChat';
import { useUploads } from '../hooks/useTaskFiles';
import { addFiles } from '../services/fileUploads';
import { taskChatService } from '../services/taskChat';
import { taskFileService } from '../services/taskFiles';
import type { ChatMessage, TaskStatus, TeamTask, User } from '../types';
import { formatDateTime } from '../utils/dates';
import { chatPartner, isWaiting, stateLabel, teamTaskState } from '../utils/teamTasks';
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
  /** The next step, from the chat: Start and Submit (the member), Mark done, Send back and Open again (the owner). */
  onStatus: (status: TaskStatus) => Promise<void>;
}

/**
 * A team task's chat: the owner and the member doing it. Opens from the chat button on the task's card, on the
 * chat page (ChatPage.tsx: the list of chats on its left on computers, the whole screen on phones).
 * New messages show up live. The Files button in the header shows every file on the task.
 */
export default function TaskChat({ task, user, onClose, backLabel = 'Back to the tasks', onRead, onOpenTask, onStatus }: Props) {
  const chat = useTaskChat(task, user, onRead);
  // Only what is sent here: files on their way to the Files section show there.
  const allUploads = useUploads(task.id, chat.files);
  const uploads = useMemo(() => allUploads.filter((u) => u.place === 'chat'), [allUploads]);

  // Who's on the other side.
  const isOwner = task.ownerId === user.id;
  const { id: otherId, name: otherName } = chatPartner(task, user.id);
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

  // Where the task stands, and its next step, under the header (Chats page review #8): the same as on its card.
  const now = useNow();
  const state = teamTaskState(task, now);
  const badge = stateLabel(state, task, isOwner ? 'owner' : 'member');
  const [stepError, setStepError] = useState('');
  const offline = !useInternet();
  const [stepAway, setStepAway] = useState(false); // (pressed without internet)
  if (stepAway && !offline) setStepAway(false);
  const step = (status: TaskStatus) => {
    setStepError('');
    setStepAway(offline);
    if (offline) return;
    onStatus(status).catch((err: unknown) => setStepError(err instanceof Error ? err.message : 'That didn’t work. Try again.'));
  };
  const bar = (
    <div className="chat-status">
      <span className={`badge ${badge.className}`}>{badge.text}</span>
      {task.dueDate && state !== 'done' && !isWaiting(state) && (
        <span className={`meta ${state === 'overdue' ? 'overdue' : ''}`}>
          <CalendarClock size={12} />
          {state === 'overdue' ? 'Overdue · ' : 'Due '}
          {formatDateTime(task.dueDate)}
        </span>
      )}
      <span className="chat-steps">
        {isOwner && isWaiting(state) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => step('in_progress')} title="Not finished yet: back to In progress">
            <Undo2 size={14} />
            <span>Send back</span>
          </button>
        )}
        {isOwner && state !== 'done' && (
          <button type="button" className={`btn btn-sm ${isWaiting(state) ? 'btn-primary' : 'btn-ghost'}`} onClick={() => step('done')} title="It’s finished: mark it Done">
            <Check size={14} />
            <span>Mark done</span>
          </button>
        )}
        {isOwner && state === 'done' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => step('in_progress')} title="Back to In progress">
            <Undo2 size={14} />
            <span>Open again</span>
          </button>
        )}
        {!isOwner && task.status === 'todo' && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => step('in_progress')} title="Move it to In progress">
            <Play size={14} />
            <span>Start</span>
          </button>
        )}
        {!isOwner && task.status === 'in_progress' && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => step('submitted')} title={`Tell ${task.ownerName} it’s finished`}>
            <Send size={14} />
            <span>Submit</span>
          </button>
        )}
      </span>
    </div>
  );

  /** Selected messages, deleted: just for you, or for everyone (files first: each goes from Files too, with its line). */
  async function deleteMessages(list: ChatMessage[], forEveryone: boolean) {
    let rest = list;
    if (forEveryone) {
      rest = list.filter((m) => !m.file);
      for (const { file } of list) {
        if (!file?.id || !file.path) continue;
        await taskFileService!.remove({ id: file.id, path: file.path });
        chat.filesGone([file.id]);
      }
    }
    if (rest.length) {
      await taskChatService!.deleteMessages(rest.map((m) => m.id), forEveryone);
      rest.forEach((m) => chat.applyDeleted(m.id, !forEveryone));
    }
    onRead?.(); // (the list of chats shows the newest message)
  }

  return (
    <ChatView
      chat={chat}
      user={user}
      draftKey={task.id}
      unread={task.chatUnread}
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
      bar={bar}
      notice={stepAway ? 'You’re offline. The task’s next step needs internet.' : stepError}
      closedNote={closedNote}
      filesAsButton
      // The same rules as in Files: the owner any file, the member their own until the task is Done.
      canDeleteFile={(m) => isOwner || (task.status !== 'done' && m.senderId === user.id)}
      onDeleteFile={(file) => taskFileService!.remove(file)}
      onDeleteMessages={deleteMessages}
      canAttach={canAttach}
      onAttach={(files) => addFiles(task.id, files, 'chat')}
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
