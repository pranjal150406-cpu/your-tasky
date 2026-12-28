import { CalendarClock, Check, CircleCheckBig, Flag, ListX, MessageCircle, Paperclip, Pencil, Play, Send, Trash2, Undo2, UsersRound } from 'lucide-react';
import { PRIORITY_LABELS } from '../constants';
import { useFlashCard } from '../hooks/useFlashCard';
import { useFollows } from '../hooks/useShapes';
import { useUploads } from '../hooks/useTaskFiles';
import type { TaskStatus, TeamTask } from '../types';
import { dueWhen, formatDateTime, timeAgo } from '../utils/dates';
import { chatPartner, dueSoon, isWaiting, teamTaskState } from '../utils/teamTasks';
import { initials } from './Avatar';
import TaskSteps from './TaskSteps';
import TaskText from './TaskText';

interface Props {
  task: TeamTask;
  /** Current time (refreshed every minute), so a task turns overdue live. */
  now: Date;
  /** owner: you gave this task. member: it was given to you. */
  viewer: 'owner' | 'member';
  /** Show which team it's from (lists with tasks from several teams). */
  showTeam?: boolean;
  onOpen: () => void;
  /** "Show more", or the files: opens the task's window, with all of its text and files. */
  onDetails: () => void;
  /** Opens the task's chat. */
  onChat: () => void;
  /** Chat messages you haven't read (0 while its chat is open). */
  unread: number;
  onStatus: (status: TaskStatus) => void;
  /** Owner only. */
  onDelete?: () => void;
  /** The member, on a done task: take it off your own list (the owner keeps it). */
  onHide?: () => void;
  /** Pointed at from a notification: scroll to this card and make it glow (a new number each time; 0 = no). */
  flash?: number;
}

/** The first name, for short labels: "Bea Boss" → "Bea". */
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Why the person who does the task can't any more (the owner can give it to someone else). */
const goneNote = (task: TeamTask) => (!task.assigneeId ? 'account deleted' : !task.assigneeInTeam ? 'left the team' : '');

/** Who does the task, as the owner sees it on the card. */
function Person({ name, note }: { name: string; note: string }) {
  return (
    <span className={`meta person ${note ? 'gone' : ''}`} title={note ? `${name} (${note}): you can give this task to someone else` : `Given to ${name}`}>
      <span className="person-name">{name}</span>
      {note && <span className="person-note">· {note}</span>}
    </span>
  );
}

/**
 * 📎 on the card: how many files the task has, how far your uploads to it are, or that some failed
 * (open the task to try them again). Pressing it opens the task's window. Nothing when there are none.
 */
function FilesMeta({ task, onOpen }: { task: TeamTask; onOpen: () => void }) {
  const uploads = useUploads(task.id).filter((u) => !u.arrived); // (those that have arrived are in the task's own number)
  const failed = uploads.filter((u) => u.error).length;
  const going = uploads.filter((u) => !u.error);
  if (!task.fileCount && !uploads.length) return null;
  const files = `${task.fileCount} file${task.fileCount === 1 ? '' : 's'}`;
  const size = going.reduce((n, u) => n + u.size, 0);
  const pct = Math.min(99, Math.floor((going.reduce((n, u) => n + u.loaded, 0) / Math.max(size, 1)) * 100));
  const text = failed
    ? `${failed} file${failed === 1 ? '' : 's'} not added`
    : going.length
      ? `${task.fileCount ? `${task.fileCount} · ` : ''}uploading ${pct}%`
      : files;
  return (
    <button
      type="button"
      className={`files-chip ${failed ? 'failed' : ''}`}
      // The card is a button too (it opens the chat): this press isn't for it.
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation()} // (Esc still closes what it opened)
      title={failed ? 'Open the task to try again' : 'Open the task and its files'}
      aria-haspopup="dialog"
    >
      <Paperclip size={12} />
      {text}
    </button>
  );
}

/**
 * A team task's card (the look: picked by the user 27 Dec 2026, "Steps"): the face of the person on the other side, with
 * a ring in the priority's colour, what to do, and under it how far it is, with the button for the next step. The owner
 * sees who does it and checks the work; the member moves it along. A done one is small: ticked, without the steps.
 */
export default function TeamTaskItem({ task, now, viewer, showTeam = false, onOpen, onDetails, onChat, unread, onStatus, onDelete, onHide, flash = 0 }: Props) {
  const state = teamTaskState(task, now);
  const done = state === 'done';
  const overdue = state === 'overdue';
  const waiting = isWaiting(state);
  const late = state === 'submitted_late';
  const soon = dueSoon(task, now); // due today: the card glows in its priority's colour; tomorrow: softer (styles.css)
  const ref = useFlashCard<HTMLLIElement>(flash);
  const follows = useFollows();
  const owner = viewer === 'owner';
  const other = owner ? chatPartner(task, task.ownerId).name : task.ownerName;
  const gone = owner ? goneNote(task) : '';

  return (
    <li
      ref={ref}
      data-id={task.id} // (for moving the cards: useListMotion)
      className={`task team-task ${follows ? 'from-shape' : ''} ${done ? 'is-done small' : ''} ${overdue ? 'is-overdue' : ''} ${waiting && owner ? 'is-waiting' : ''} ${soon ? `due-${soon}` : ''} ${flash ? 'flash' : ''} priority-edge-${task.priority}`}
    >
      <div className="task-top">
        <div
          className="task-body"
          role="button"
          tabIndex={0}
          // Pressing the card opens its chat (asked by the user 21 Dec 2026). The owner edits with ✎; the task's window
          // (what the owner wrote, read-only for the member) opens from the task's name at the top of the chat.
          onClick={onChat}
          onKeyDown={(e) => {
            // Like a button: Enter or Space. preventDefault, or the rest of this key press reaches what has just
            // opened (the window's first box, or the chat's message box) and saves or sends it at once.
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onChat();
            }
          }}
          aria-label={`${task.title}: open the chat`}
        >
          <span className={`avatar task-face ${gone ? 'gone' : ''}`} aria-hidden="true">{initials(other) || '?'}</span>
          <div className="task-words">
            {/* Who gave it wrote it, so one line will do; who does it needs to read what to do. */}
            <div className="task-text">
              <TaskText title={task.title} description={task.description} lines={owner ? 1 : 3} onMore={onDetails} />
            </div>

            <div className="task-meta">
              {owner ? <Person name={other} note={gone} /> : <span className="meta person">From {other}</span>}
              <span className={`badge priority-${task.priority}`}>
                <Flag size={12} />
                {PRIORITY_LABELS[task.priority]}
              </span>
              {task.startDate && !done && !waiting && (
                <span className="meta">
                  <Play size={12} />
                  Starts {dueWhen(task.startDate)}
                </span>
              )}
              {task.dueDate && (
                <span className={`meta ${overdue ? 'overdue' : ''} ${soon ? 'due-chip' : ''}`}>
                  <CalendarClock size={13} />
                  {overdue ? `Overdue · ${formatDateTime(task.dueDate)}` : `Due ${dueWhen(task.dueDate)}`}
                </span>
              )}
              {task.submittedAt && waiting && (
                <span className={`meta ${late ? 'late' : ''}`} title={formatDateTime(task.submittedAt)}>
                  <Send size={12} />
                  {late ? 'Submitted late · ' : 'Submitted '}
                  {timeAgo(task.submittedAt, now.getTime()).replace(/^(Just|Yesterday)/, (w) => w.toLowerCase())}
                </span>
              )}
              {task.completedAt && (
                <span className="meta completed">
                  <CircleCheckBig size={13} />
                  Done {dueWhen(task.completedAt)}
                </span>
              )}
              <FilesMeta task={task} onOpen={onDetails} />
              {showTeam && (
                <span className="meta">
                  <UsersRound size={13} />
                  {task.teamName}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Done: a tick on the face. The owner can open the task again with it; for the member it only shows it. */}
        {done && owner && (
          <button
            type="button"
            className="check checked"
            onClick={() => onStatus('in_progress')}
            aria-label="Open it again (back to Started)"
            title="Open it again (back to Started)"
          >
            <Check size={13} strokeWidth={3} />
          </button>
        )}
        {done && !owner && (
          <span className="check check-static checked" aria-hidden="true">
            <Check size={13} strokeWidth={3} />
          </span>
        )}

        <div className="task-side">
          {/* The task's chat (owner ↔ the member doing it), always in sight; the number = messages you haven't read. */}
          <button
            type="button"
            className={`chat-btn ${unread ? 'has-unread' : ''}`}
            onClick={onChat}
            aria-label={unread ? `Chat: ${unread} new message${unread === 1 ? '' : 's'}` : 'Chat'}
            title={unread ? `${unread} new message${unread === 1 ? '' : 's'}` : 'Chat about this task'}
          >
            <MessageCircle size={19} />
            {unread > 0 && <span className="chat-btn-count">{unread > 99 ? '99+' : unread}</span>}
          </button>
          {owner && (
            // (On phones: in the pills' last row, at the right.)
            <div className="task-actions">
              <button type="button" className="icon-btn" onClick={onOpen} title="Edit" aria-label="Edit">
                <Pencil size={16} />
              </button>
              {onDelete && (
                <button type="button" className="icon-btn danger" onClick={onDelete} title="Delete" aria-label="Delete">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          )}
          {!owner && done && onHide && (
            <div className="task-actions">
              <button
                type="button"
                className="icon-btn"
                onClick={onHide}
                title={`Remove from my list (${firstName(task.ownerName)} keeps it)`}
                aria-label={`Remove “${task.title}” from my list`}
              >
                <ListX size={16} />
              </button>
            </div>
          )}
        </div>
      </div>

      {!done && (
        <div className="task-foot">
          {/* The member can't mark it Done: only the owner does, once they've checked it. */}
          <TaskSteps status={task.status} viewer={viewer} onDone={owner ? () => onStatus('done') : undefined} />
          {/* The button for the next step, always in sight (not only on hover). */}
          {!owner && task.status === 'todo' && (
            <div className="task-next">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onStatus('in_progress')} title={`Tell ${task.ownerName} you've started`}>
                <Play size={14} />
                <span>Start</span>
              </button>
            </div>
          )}
          {!owner && task.status === 'in_progress' && (
            <div className="task-next">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onStatus('submitted')} title={`Tell ${task.ownerName} it's finished`}>
                <Send size={14} />
                <span>Submit</span>
              </button>
            </div>
          )}
          {owner && waiting && (
            <div className="task-next">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onStatus('in_progress')} title="Not finished yet: back to Started">
                <Undo2 size={14} />
                <span>Send back</span>
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onStatus('done')} title="It's finished: mark it Done">
                <Check size={14} />
                <span>Mark done</span>
              </button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
