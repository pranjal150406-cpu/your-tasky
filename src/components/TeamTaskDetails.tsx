import { CalendarClock, Check, Flag, MessageCircle, Pencil, Play, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MEMBER_STATUSES, PRIORITY_LABELS, STATUS_LABELS } from '../constants';
import type { TaskStatus, TeamTask, User } from '../types';
import { formatDateTime } from '../utils/dates';
import { stateLabel, teamTaskState } from '../utils/teamTasks';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';
import { TaskWindowFiles } from './TaskFiles';

interface Props {
  task: TeamTask;
  user: User;
  now: Date;
  onClose: () => void;
  /** Saves a new status straight away. */
  onStatus: (status: TaskStatus) => Promise<void>;
  /** Goes to the task's chat (null: the window was opened from it, so closing is enough). */
  onChat: (() => void) | null;
  /** The owner: to the window that changes the task. */
  onEdit?: () => void;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses: the page closes it when Back is pressed). */
  closeRef?: CloseRef;
}

/**
 * A team task, all of it: the whole text on the left, and what goes with it on the right (its files and links). On a
 * phone the right side goes underneath. Opened with "Show more" or "3 files" on the card, and for the member also from
 * the task's name in its chat (asked by the user 26 Dec 2026). Its top has the priority's colour and the card's lines.
 *
 * The member sees what they need, then their own work, and moves the task along: To do → In progress → Submitted (and
 * takes a submission back while the owner hasn't checked it). The owner sees the work first, then what they gave, and
 * goes on to Edit. Only the owner marks it Done.
 */
export default function TeamTaskDetails({ task, user, now, onClose, onStatus, onChat, onEdit, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [saving, setSaving] = useState<TaskStatus | null>(null);
  const [error, setError] = useState('');
  const viewer = task.ownerId === user.id ? 'owner' : 'member';
  const state = teamTaskState(task, now);
  const badge = stateLabel(state, task, viewer);
  const done = task.status === 'done';

  // ✕, Esc, a tap outside, Back: it fades and slides down, then goes (Team pages review #8, like the task window).
  const { closing, close } = useClosing(onClose);
  useCloseRef(closeRef, () => {
    close();
    return true;
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  async function choose(status: TaskStatus) {
    if (status === task.status || saving) return;
    setError('');
    setSaving(status);
    try {
      await onStatus(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(null);
    }
  }

  const rows: [string, string][] = [
    ['Team', task.teamName],
    ...(task.startDate ? [['Starts', formatDateTime(task.startDate)] as [string, string]] : []),
    ['Given', formatDateTime(task.createdAt)],
    ...(task.submittedAt ? [['Submitted', formatDateTime(task.submittedAt)] as [string, string]] : []),
    ...(task.completedAt ? [['Done', formatDateTime(task.completedAt)] as [string, string]] : []),
  ];

  return (
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`modal task-window priority-edge-${task.priority}`} role="dialog" aria-modal="true" aria-labelledby="team-task-title">
        <header className="task-window-head">
          <div className="task-window-top">
            <p className="details-from">{viewer === 'member' ? `Task from ${task.ownerName}` : `Task for ${task.assigneeName ?? 'nobody'}`}</p>
            <button type="button" className="icon-btn" onClick={close} aria-label="Close">
              <X size={18} />
            </button>
          </div>
          <h2 id="team-task-title" className="details-title">{task.title}</h2>
          <div className="task-meta">
            <span className={`badge priority-${task.priority}`}>
              <Flag size={11} />
              {PRIORITY_LABELS[task.priority]}
            </span>
            <span className={`badge ${badge.className}`}>{badge.text}</span>
            <span className={`meta task-window-due ${state === 'overdue' ? 'overdue' : ''}`}>
              <CalendarClock size={12} />
              {task.dueDate ? `${state === 'overdue' ? 'Overdue · ' : 'Due '}${formatDateTime(task.dueDate)}` : 'No due date'}
            </span>
          </div>
        </header>

        <div className="task-window-cols">
          <div className="task-window-text">
            <p className={`details-text ${task.description ? '' : 'muted'}`}>{task.description || 'No details.'}</p>

            <dl className="timeline-info details-info">
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>

            {viewer === 'member' && (
              <div className="field">
                <span className="label">Status</span>
                {done ? (
                  <p className="details-done">
                    <Check size={16} />
                    <span>Done: {task.ownerName} checked it. Only they can open it again.</span>
                  </p>
                ) : (
                  <>
                    <div className="segmented" role="group" aria-label="Status">
                      {MEMBER_STATUSES.map((s) => (
                        <button
                          type="button"
                          key={s}
                          className={task.status === s ? `active status-${s}` : ''}
                          aria-pressed={task.status === s}
                          disabled={Boolean(saving)}
                          onClick={() => void choose(s)}
                        >
                          {saving === s ? <span className="btn-spinner" /> : s === 'submitted' ? <Send size={13} /> : null}
                          {STATUS_LABELS[s]}
                        </button>
                      ))}
                    </div>
                    <span className="field-hint">
                      {task.status === 'submitted'
                        ? `${task.ownerName} will check it and mark it Done, or send it back. Changed your mind? Pick In progress.`
                        : `Finished? Add your work under Your work, then press Submit, and ${task.ownerName} will check it.`}
                    </span>
                  </>
                )}
              </div>
            )}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
          </div>

          <aside className="task-window-side" aria-label="Files and links">
            <TaskWindowFiles task={task} user={user} />
          </aside>
        </div>

        <footer className="modal-footer">
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onChat ?? close}>
            <MessageCircle size={16} />
            <span>{onChat ? 'Open chat' : 'Back to the chat'}</span>
          </button>
          {viewer === 'owner' && onEdit && (
            <button type="button" className="btn btn-primary" onClick={onEdit}>
              <Pencil size={15} />
              <span>Edit task</span>
            </button>
          )}
          {viewer === 'member' && (task.status === 'todo' || task.status === 'in_progress') && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={Boolean(saving)}
              onClick={() => void choose(task.status === 'todo' ? 'in_progress' : 'submitted')}
            >
              {saving ? <span className="btn-spinner" /> : task.status === 'todo' ? <Play size={15} /> : <Send size={15} />}
              <span>{task.status === 'todo' ? 'Start' : 'Submit'}</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
