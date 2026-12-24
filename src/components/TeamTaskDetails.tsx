import { Check, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MEMBER_STATUSES, PRIORITY_LABELS, STATUS_LABELS } from '../constants';
import type { TaskStatus, TeamTask, User } from '../types';
import { formatDateTime } from '../utils/dates';
import { teamTaskState } from '../utils/teamTasks';
import { useCloseRef, type CloseRef } from '../hooks/useBackCloses';
import { useClosing } from '../hooks/useClosing';
import { useScrollLock } from '../hooks/useScrollLock';
import TaskFiles from './TaskFiles';

interface Props {
  task: TeamTask;
  user: User;
  now: Date;
  onClose: () => void;
  /** Saves a new status straight away. */
  onStatus: (status: TaskStatus) => Promise<void>;
  /** Gets the window's close (true: it closed), for Back (see useBackCloses: the page closes it when Back is pressed). */
  closeRef?: CloseRef;
}

/**
 * The member's window for a task given to them: everything the owner wrote, and where it stands.
 * They can't change the details, only move it along: To do → In progress → Submitted (and take a
 * submission back while the owner hasn't checked it). Only the owner marks it Done.
 */
export default function TeamTaskDetails({ task, user, now, onClose, onStatus, closeRef }: Props) {
  useScrollLock(); // the page behind the window doesn't scroll
  const [saving, setSaving] = useState<TaskStatus | null>(null);
  const [error, setError] = useState('');
  const state = teamTaskState(task, now);
  const done = task.status === 'done';

  // ✕, Close, Esc, a tap outside, Back: it fades and slides down, then goes (Team pages review #8, like the task window).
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
    ['Priority', PRIORITY_LABELS[task.priority]],
    ...(task.startDate ? [['Starts', formatDateTime(task.startDate)] as [string, string]] : []),
    ['Due', task.dueDate ? formatDateTime(task.dueDate) : 'No due date'],
    ['Given', formatDateTime(task.createdAt)],
    ...(task.submittedAt ? [['Submitted', formatDateTime(task.submittedAt)] as [string, string]] : []),
    ...(task.completedAt ? [['Done', formatDateTime(task.completedAt)] as [string, string]] : []),
  ];

  return (
    <div className={`modal-overlay ${closing ? 'closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="team-task-title">
        <header className="modal-header">
          <h2 id="team-task-title" className="details-from">Task from {task.ownerName}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <div>
            <p className="details-title">{task.title}</p>
            {task.description ? (
              <p className="details-text">{task.description}</p>
            ) : (
              <p className="details-text muted">No details.</p>
            )}
          </div>

          {/* The owner's files (instructions) and your work: add them here, in the chat, or drop them on this window. */}
          <TaskFiles task={task} user={user} />

          <dl className="timeline-info details-info">
            {rows.map(([label, value]) => (
              <div key={label} className={label === 'Due' && state === 'overdue' ? 'overdue' : undefined}>
                <dt>{label}</dt>
                <dd>{label === 'Due' && state === 'overdue' ? `Overdue · ${value}` : value}</dd>
              </div>
            ))}
          </dl>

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
                    : `Finished? Add your work under Files, then pick Submitted, and ${task.ownerName} will check it.`}
                </span>
              </>
            )}
          </div>

          {error && <p className="form-error">{error}</p>}
        </div>

        <footer className="modal-footer">
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={close}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
}
