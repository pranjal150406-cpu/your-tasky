import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PRIORITIES, PRIORITY_LABELS, STATUSES, STATUS_LABELS } from '../constants';
import type { Priority, Task, TaskInput, TaskStatus } from '../types';
import { atHour, formatDateTime, fromInputValue, toInputValue } from '../utils/dates';

interface Props {
  /** The task being edited, or null when creating a new one. */
  task: Task | null;
  onClose: () => void;
  onSave: (input: TaskInput) => Promise<void>;
  onDelete?: () => void;
}

function quickDue(option: 'today' | 'tomorrow' | 'week'): string {
  let d: Date;
  if (option === 'today') {
    d = atHour(0, 18);
    if (d <= new Date()) d = atHour(0, 23);
  } else {
    d = atHour(option === 'tomorrow' ? 1 : 7, 9);
  }
  return toInputValue(d.toISOString());
}

export default function TaskModal({ task, onClose, onSave, onDelete }: Props) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [description, setDescription] = useState(task?.description ?? '');
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? 'todo');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 'medium');
  const [start, setStart] = useState(toInputValue(task?.startDate ?? null));
  const [due, setDue] = useState(toInputValue(task?.dueDate ?? null));
  const [error, setError] = useState('');
  const [titleError, setTitleError] = useState(false);
  const [saving, setSaving] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit() {
    setError('');
    if (!title.trim()) {
      setTitleError(true);
      titleRef.current?.focus();
      return;
    }
    if (start && due && new Date(due) < new Date(start)) {
      return setError('The due date can’t be before the start date.');
    }
    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        status,
        priority,
        startDate: fromInputValue(start),
        dueDate: fromInputValue(due),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setSaving(false);
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-modal-title"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <header className="modal-header">
          <h2 id="task-modal-title">{task ? 'Edit task' : 'New task'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          <label className="field">
            <span className="label">
              Title <span className="required">*</span>
            </span>
            <input
              ref={titleRef}
              className={`input title-input ${titleError ? 'invalid' : ''}`}
              placeholder="What needs to be done?"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                if (titleError) setTitleError(false);
              }}
              aria-invalid={titleError}
              autoFocus
            />
            {titleError && <span className="field-error">Please type a title for your task here.</span>}
          </label>
          <label className="field">
            <span className="label">
              Details <span className="optional">(optional)</span>
            </span>
            <textarea
              className="input"
              placeholder="Any notes, links or steps"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="field-grid">
            <div className="field">
              <span className="label">Status</span>
              <div className="segmented">
                {STATUSES.map((s) => (
                  <button
                    type="button"
                    key={s}
                    className={status === s ? `active status-${s}` : ''}
                    aria-pressed={status === s}
                    onClick={() => setStatus(s)}
                  >
                    {STATUS_LABELS[s]}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <span className="label">Priority</span>
              <div className="segmented">
                {PRIORITIES.map((p) => (
                  <button
                    type="button"
                    key={p}
                    className={priority === p ? `active priority-${p}` : ''}
                    aria-pressed={priority === p}
                    onClick={() => setPriority(p)}
                  >
                    {PRIORITY_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span className="label">Start date</span>
              <input type="datetime-local" className="input" value={start} onChange={(e) => setStart(e.target.value)} />
            </label>

            <label className="field">
              <span className="label">Due date</span>
              <input type="datetime-local" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
              <div className="chips">
                <button type="button" className="chip" onClick={() => setDue(quickDue('today'))}>Today</button>
                <button type="button" className="chip" onClick={() => setDue(quickDue('tomorrow'))}>Tomorrow</button>
                <button type="button" className="chip" onClick={() => setDue(quickDue('week'))}>Next week</button>
                {due && <button type="button" className="chip" onClick={() => setDue('')}>Clear</button>}
              </div>
            </label>
          </div>

          {task && (
            <dl className="timeline-info">
              <div><dt>Added</dt><dd>{formatDateTime(task.createdAt)}</dd></div>
              <div><dt>Last updated</dt><dd>{formatDateTime(task.updatedAt)}</dd></div>
              {task.completedAt && <div><dt>Completed</dt><dd>{formatDateTime(task.completedAt)}</dd></div>}
            </dl>
          )}

          {error && <p className="form-error">{error}</p>}
        </div>

        <footer className="modal-footer">
          {task && onDelete && (
            <button type="button" className="btn btn-danger-ghost" onClick={onDelete}>
              Delete
            </button>
          )}
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {task ? 'Save changes' : 'Add task'}
          </button>
        </footer>
      </form>
    </div>
  );
}
